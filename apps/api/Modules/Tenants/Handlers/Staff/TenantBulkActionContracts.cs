using PublyApp.Api.Lib.Bulk;

using ServiceBulkTenantActionResult =
	PublyApp.Api.Modules.Tenants.Services.BulkTenantActionResult;

namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

public sealed class BulkTenantActionResult {
	public required int SucceededCount { get; init; }
	public required int FailedCount { get; init; }
	public required List<BulkTenantActionFailedItem> FailedItems { get; init; }

	public static BulkTenantActionResult FromService(
		ServiceBulkTenantActionResult result
	) {
		return new() {
			SucceededCount = result.SucceededCount,
			FailedCount = result.FailedCount,
			FailedItems = result.FailedItems.Select(f => new BulkTenantActionFailedItem {
				TenantId = f.TenantId,
				Error = f.Error,
				ErrorKey = f.ErrorKey
			}).ToList()
		};
	}
}

public sealed class BulkTenantActionFailedItem {
	public required Guid TenantId { get; init; }
	public required string Error { get; init; }
	public string? ErrorKey { get; init; }
}

internal static class TenantBulkActionOptions {
	public static BulkActionOptions<ServiceBulkTenantActionResult, BulkTenantActionResult>
		Create(
			Func<IReadOnlyList<Guid>, CancellationToken, Task<ServiceBulkTenantActionResult>> operation,
			string completedLogTemplate, string auditAction,
			string auditFailureLogTemplate,
			Func<ServiceBulkTenantActionResult, object?> buildAuditDetails
		) {
		return new(
			operation,
			completedLogTemplate,
			(result, _) => result.SucceededIds,
			BulkActionAudits.PerTarget(
				auditAction,
				(logger, exception, actorUserId, _) =>
					logger.LogWarning(exception, auditFailureLogTemplate, actorUserId),
				buildAuditDetails
			),
			BulkTenantActionResult.FromService
		);
	}
}
