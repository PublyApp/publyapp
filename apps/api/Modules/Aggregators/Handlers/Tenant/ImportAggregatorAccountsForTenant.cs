using System.Text.Json;

using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Bulk;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Aggregators.Audit;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Aggregators.Services;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Publishing.Services;
using PublyApp.Api.Modules.SocialAccounts.Handlers.Tenant;
using PublyApp.Api.Modules.SocialAccounts.Lib;
using PublyApp.Api.Modules.SocialAccounts.Services;

namespace PublyApp.Api.Modules.Aggregators.Handlers.Tenant;

public record ImportAggregatorAccountsBody {
	public const int MaxAccounts = 50;

	public required JsonElement AggregatorAccountIds { get; init; }

	public IReadOnlyList<string> GetAggregatorAccountIds() {
		return [.. this.AggregatorAccountIds.EnumerateArray()
			.Select(item => item.GetString() ?? string.Empty)];
	}
}

public class ImportAggregatorAccountsBodyValidator : AbstractValidator<ImportAggregatorAccountsBody> {
	public ImportAggregatorAccountsBodyValidator() {
		this.RuleFor(x => x.AggregatorAccountIds)
			.MustBeRequiredStringArray(
				"AggregatorAccountIds", "account id", ImportAggregatorAccountsBody.MaxAccounts
			);
	}
}

public sealed class ImportAggregatorAccountsForTenantResponse {
	public required IReadOnlyList<SocialAccountListItem> Accounts { get; init; }
}

/// <summary>
/// « Importer depuis {aggregator} »: turns the chosen listed accounts into social accounts
/// delivered through the organisation's own key. Idempotent (a re-import refreshes).
/// </summary>
public sealed class ImportAggregatorAccountsForTenant {
	public static async Task<Results<
		Ok<ImportAggregatorAccountsForTenantResponse>,
		AppNotFoundHttpResult,
		AppBadRequestHttpResult,
		AppConflictHttpResult,
		AppProviderUnavailableHttpResult,
		AppValidationProblemHttpResult
	>> Handle(
		[FromRoute] string kind,
		[FromBody] ImportAggregatorAccountsBody body,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] AggregatorConnectionService connectionService,
		[FromServices] IPublicationQueueService publicationQueueService,
		[FromServices] IPublicationStatusTransitionService transitions,
		[FromServices] IProviderAvailability providerAvailability,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] ILogger<ImportAggregatorAccountsForTenant> logger,
		CancellationToken cancellationToken = default
	) {
		if (!Guid.TryParse(authContext.TenantId, out var tenantId)) {
			throw new InvalidOperationException($"{nameof(authContext.TenantId)} is not a GUID");
		}

		var account = authContext.GetRequiredTenantAccount();
		var parsedKind = AggregatorKindWire.Parse(kind);
		if (parsedKind is not { } aggregatorKind || !connectionService.IsKnown(aggregatorKind)) {
			return TypedProblems.NotFound("Aggregator not found", ResponseKeys.AggregatorNotFound);
		}

		var result = await connectionService.ImportAccountsAsync(
			aggregatorKind, body.GetAggregatorAccountIds(), providerAvailability.IsEnabled, cancellationToken
		);
		switch (result) {
			case ImportAggregatorAccountsResult.NotFound:
				return TypedProblems.NotFound(
					"No key saved for this aggregator", ResponseKeys.AggregatorConnectionNotFound
				);
			case ImportAggregatorAccountsResult.Rejected rejected:
				return TypedProblems.BadRequest(rejected.Cause, ResponseKeys.AggregatorKeyRefused);
			case ImportAggregatorAccountsResult.Unreachable unreachable:
				return TypedProblems.ProviderUnavailable(unreachable.Cause, ResponseKeys.ProviderUnreachable);
			case ImportAggregatorAccountsResult.NotImportable notImportable:
				return ImportAggregatorAccountsForTenant._Refused(
					notImportable.AggregatorAccountIds,
					"is not in this organisation's list on the aggregator, or cannot be imported yet"
				);
			case ImportAggregatorAccountsResult.Disabled disabled:
				return ProviderDisabledProblem.For(disabled.Provider);
			case ImportAggregatorAccountsResult.Conflict conflict:
				return TypedProblems.Conflict(
					$"Already connected directly: {string.Join(", ", conflict.AggregatorAccountIds)}. "
						+ "Disconnect it first to import it through the aggregator.",
					ResponseKeys.AggregatorAccountAlreadyConnected
				);
			case ImportAggregatorAccountsResult.Imported imported:
				// A page that works again resumes its paused posts like a native reconnect.
				foreach (var revived in imported.Accounts.Where(item => item.Revived)) {
					await connectionService.WithAccountLockAsync(
						revived.Account.GetRequiredId(),
						() => ReconnectSocialAccountForTenant.ResumeQueueAsync(
							publicationQueueService, transitions, tenantId, revived.Account.GetRequiredId(), cancellationToken
						),
						cancellationToken
					);
				}

				await ImportAggregatorAccountsForTenant._AuditAsync(
					auditLogService, logger, account.UserId, tenantId, kind, imported, cancellationToken
				);
				return TypedResults.Ok(new ImportAggregatorAccountsForTenantResponse {
					Accounts = [.. imported.Accounts.Select(item => SocialAccountService.ToListItem(item.Account))],
				});
			default:
				throw new InvalidOperationException(
					$"Unhandled ImportAggregatorAccountsResult kind '{result.GetType().Name}'."
				);
		}
	}

	private static AppValidationProblemHttpResult _Refused(IReadOnlyList<string> ids, string reason) {
		return TypedProblems.ValidationProblem(
			"Some chosen accounts cannot be imported",
			ResponseKeys.AggregatorAccountNotImportable,
			new Dictionary<string, string[]> {
				["aggregatorAccountIds"] = [.. ids.Select(id => $"'{id}' {reason}.")],
			}
		);
	}

	// Ids, handle and platform only: nothing about the key ever reaches an audit row. One
	// INSERT for the batch, best effort: the accounts are already committed, so a logging
	// failure must not turn a successful import into a 500.
	private static Task _AuditAsync(
		IAuditLogService auditLogService,
		ILogger logger,
		Guid userId,
		Guid tenantId,
		string kind,
		ImportAggregatorAccountsResult.Imported imported,
		CancellationToken cancellationToken
	) {
		var byId = imported.Accounts.ToDictionary(item => item.Account.GetRequiredId());
		return BulkActionAudits.WriteManyBestEffortAsync(
			auditLogService,
			userId,
			AggregatorAuditActions.Aggregator.Account.Imported,
			[.. byId.Keys],
			id => new {
				TenantId = tenantId,
				Kind = kind,
				Provider = SocialAccountWire.FormatProvider(byId[id].Account.Provider),
				byId[id].Account.DisplayHandle,
				byId[id].Account.AggregatorAccountId,
				byId[id].Created,
			},
			(log, exception, _, count) => log.LogError(
				exception, "Failed to write {Count} aggregator import audit rows", count
			),
			logger,
			cancellationToken
		);
	}
}
