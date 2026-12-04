using System.Text.Json;

using Microsoft.AspNetCore.Http.HttpResults;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

internal sealed record StaffUserBulkActionOptions(
	Func<IReadOnlyCollection<Guid>, CancellationToken, Task<BulkStaffUserActionResult>>
		Operation,
	string CompletedLogTemplate,
	string AuditAction,
	Func<BulkStaffUserActionResult, IReadOnlyList<Guid>, IReadOnlyList<Guid>>
		SelectSucceededUserIds,
	Func<
		BulkStaffUserActionResult,
		IReadOnlyList<Guid>,
		IReadOnlyList<Guid>,
		object
	> BuildAuditDetails
);

internal static class StaffUserBulkActionRunner {
	public static async Task<Ok<BulkStaffUserActionResult>> RunAsync(
		JsonElement userIdsElement,
		StaffUserBulkActionOptions options,
		IAuditLogService auditLogService,
		IRequestAuthContext authContext,
		ILogger logger,
		CancellationToken cancellationToken
	) {
		var account = authContext.GetRequiredStaffAccount();

		var userIds = userIdsElement.ToGuidArray();
		var result = await options.Operation(userIds, cancellationToken);

		if (logger.IsEnabled(LogLevel.Information)) {
			logger.LogInformation(
				options.CompletedLogTemplate,
				result.SucceededCount,
				result.FailedCount
			);
		}

		var distinctUserIds = userIds.Distinct().ToList();
		var succeededUserIds = options.SelectSucceededUserIds(result, distinctUserIds);
		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: account.UserId,
				Action: options.AuditAction,
				TargetId: null,
				Details: options.BuildAuditDetails(
					result, distinctUserIds, succeededUserIds
				)
			),
			cancellationToken
		);

		return TypedResults.Ok(result);
	}
}
