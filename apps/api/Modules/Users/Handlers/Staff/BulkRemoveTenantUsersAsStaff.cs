using System.ComponentModel.DataAnnotations;
using System.Text.Json;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Bulk;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Audit;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public sealed class BulkRemoveTenantUsersBody {
	[Required]
	public JsonElement UserIds { get; init; }
}

public sealed class BulkRemoveTenantUsersBodyValidator
	: BulkGuidIdsValidator<BulkRemoveTenantUsersBody> {
	public BulkRemoveTenantUsersBodyValidator()
		: base(x => x.UserIds, "userIds", "userId") {
	}
}

// Wire-contract types, kept distinct from the service's BulkTenantUserActionResult /
// BulkTenantUserActionFailedItem so a future refactor of the service record can't
// silently mutate the public API contract and the generated Kiota client.
public sealed class BulkRemoveTenantUsersResult {
	public required int SucceededCount { get; init; }
	public required int FailedCount { get; init; }
	public required List<BulkRemoveTenantUsersFailedItem> FailedItems { get; init; }
}

public sealed class BulkRemoveTenantUsersFailedItem {
	public required Guid UserId { get; init; }
	// Stable token ("not-found" / "last-admin" / "cannot-act-on-owner"), not English prose — the frontend
	// translates it; see TenantUserMembershipOperations.BulkRemoveUsersFromTenantAsync.
	public required string Error { get; init; }
}

public sealed class BulkRemoveTenantUsersAsStaff {
	public static async Task<
		Results<Ok<BulkRemoveTenantUsersResult>, AppBadRequestHttpResult>
	> Handle(
		[FromRoute] string tenantId,
		[FromBody] BulkRemoveTenantUsersBody body,
		[FromServices] ITenantUserMembershipService tenantUserMembershipService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<BulkRemoveTenantUsersAsStaff> logger,
		CancellationToken cancellationToken = default
	) {
		// Resolve the staff principal before the mutation, as this handler always did.
		_ = authContext.GetRequiredStaffAccount();

		if (!Guid.TryParse(tenantId, out var tenantIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid tenant ID",
				ResponseKeys.MalformedId
			);
		}

		return await BulkActionRunner.RunAsync(
			body.UserIds,
			new BulkActionOptions<
				BulkTenantUserActionResult, BulkRemoveTenantUsersResult
			>(
				Operation: (userIds, token) =>
					tenantUserMembershipService.BulkRemoveUsersFromTenantAsync(
						new BulkRemoveUsersFromTenantArgs(
							TenantId: tenantIdGuid,
							UserIds: userIds,
							Actor: RoleAssignmentActor.Staff(authContext.GetRequiredStaffAccount().UserId)
						),
						token
					),
				CompletedLogTemplate:
					"Bulk remove tenant users completed: {Succeeded} succeeded, {Failed} failed",
				SelectSucceededIds: (result, requestedIds) => BulkSucceededIds.ExceptFailed(
					requestedIds, result.FailedItems, item => item.UserId),
				// Per docs/guides/bulk-action-ux-conventions.md §6: one row per succeeded
				// item via LogManyAsync (not a loop of LogAsync), wrapped in try/catch —
				// the membership transaction has already committed by this point, so a
				// logging hiccup must never turn an already-successful bulk remove into
				// a 500.
				WriteAuditAsync: BulkActionAudits.PerTarget<BulkTenantUserActionResult>(
					UserAuditActions.Tenant.User.Bulk.Removed,
					(logger, exception, _, _) => logger.LogError(
						exception, "Failed to write audit logs for bulk remove"),
					_ => new { TenantId = tenantIdGuid }
				),
				BuildResponse: result => new BulkRemoveTenantUsersResult {
					SucceededCount = result.SucceededCount,
					FailedCount = result.FailedCount,
					FailedItems = result.FailedItems
						.Select(item => new BulkRemoveTenantUsersFailedItem {
							UserId = item.UserId,
							Error = item.Error
						})
						.ToList()
				}
			),
			auditLogService,
			authContext,
			logger,
			cancellationToken
		);
	}
}
