using System.Text.Json;

using Microsoft.AspNetCore.Http.HttpResults;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Modules.AuditLogs.Services;

using ServiceBulkTenantActionResult =
	PublyApp.Api.Modules.Tenants.Services.BulkTenantActionResult;

namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

internal sealed record TenantBulkActionOptions(
	Func<IReadOnlyList<Guid>, CancellationToken, Task<ServiceBulkTenantActionResult>>
		Operation,
	string CompletedLogTemplate,
	string AuditAction,
	string AuditFailureLogTemplate,
	Func<ServiceBulkTenantActionResult, object> BuildAuditDetails
);

internal static class TenantBulkActionRunner {
	public static async Task<Results<Ok<BulkTenantActionResult>, AppBadRequestHttpResult>>
	RunAsync(
		JsonElement tenantIdsElement,
		TenantBulkActionOptions options,
		IAuditLogService auditLogService,
		IRequestAuthContext authContext,
		ILogger logger,
		CancellationToken cancellationToken
	) {
		// Parse tenant IDs (validated to be GUIDs by the validator)
		var requestedIds = tenantIdsElement.ToGuidArray().Distinct().ToList();
		var result = await options.Operation(requestedIds, cancellationToken);

		if (logger.IsEnabled(LogLevel.Information)) {
			logger.LogInformation(
				options.CompletedLogTemplate,
				result.SucceededCount,
				result.FailedCount
			);
		}

		// The bulk action already committed above; audit persistence is best-effort
		// from here so it never turns an already-successful mutation into a 500
		// (round-5 API F2 — sweep of every post-commit side effect).
		var account = authContext.AccountStaff;
		if (account is not null && result.SucceededIds.Count > 0) {
			try {
				await auditLogService.LogManyAsync(
					result.SucceededIds.Select(tenantId =>
						new CreateAuditLogArgs(
							UserId: account.UserId,
							Action: options.AuditAction,
							TargetId: tenantId,
							Details: options.BuildAuditDetails(result)
						)
					).ToList(),
					cancellationToken
				);
			} catch (Exception ex) {
				logger.LogWarning(
					ex,
					options.AuditFailureLogTemplate,
					account.UserId
				);
			}
		}

		return TypedResults.Ok(new BulkTenantActionResult {
			SucceededCount = result.SucceededCount,
			FailedCount = result.FailedCount,
			FailedItems = result.FailedItems
				.Select(f => new BulkTenantActionFailedItem {
					TenantId = f.TenantId,
					Error = f.Error
				})
				.ToList()
		});
	}
}
