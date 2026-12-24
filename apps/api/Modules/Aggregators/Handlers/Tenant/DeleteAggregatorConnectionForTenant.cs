using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Aggregators.Audit;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Aggregators.Services;
using PublyApp.Api.Modules.Aggregators.Webhooks;
using PublyApp.Api.Modules.AuditLogs.Services;

namespace PublyApp.Api.Modules.Aggregators.Handlers.Tenant;

/// <summary>Removes the key: the encrypted value is erased; no history is deleted.</summary>
public sealed class DeleteAggregatorConnectionForTenant {
	public static async Task<Results<Ok<ApiResponse>, AppNotFoundHttpResult>> Handle(
		[FromRoute] string kind,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] AggregatorConnectionService connectionService,
		[FromServices] AggregatorWebhookRegistrar webhookRegistrar,
		[FromServices] IAuditLogService auditLogService
	) {
		if (!Guid.TryParse(authContext.TenantId, out var tenantId)) {
			throw new InvalidOperationException($"{nameof(authContext.TenantId)} is not a GUID");
		}

		var account = authContext.GetRequiredTenantAccount();
		var parsedKind = AggregatorKindWire.Parse(kind);
		if (parsedKind is not { } aggregatorKind || !connectionService.IsKnown(aggregatorKind)) {
			return TypedProblems.NotFound("Aggregator not found", ResponseKeys.AggregatorNotFound);
		}

		// The aggregator can be slow: a member who leaves the page still gets the key removed.
		var webhookRemoved = await webhookRegistrar.UnregisterAsync(aggregatorKind, CancellationToken.None);
		if (!await connectionService.RemoveAsync(aggregatorKind, CancellationToken.None)) {
			return TypedProblems.NotFound("No key saved for this aggregator", ResponseKeys.AggregatorConnectionNotFound);
		}

		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: account.UserId,
				Action: AggregatorAuditActions.Aggregator.Connection.Removed,
				TargetId: null,
				Details: new { TenantId = tenantId, Kind = kind, WebhookRemoved = webhookRemoved }
			),
			CancellationToken.None
		);

		return TypedResults.Ok(
			webhookRemoved
				? ApiResponse.Create("Aggregator key removed", ResponseKeys.AggregatorConnectionRemovedSuccess)
				: ApiResponse.Create(
					"Key removed, but the aggregator kept its webhook: delete it there",
					ResponseKeys.AggregatorConnectionRemovedWebhookKept
				)
		);
	}
}
