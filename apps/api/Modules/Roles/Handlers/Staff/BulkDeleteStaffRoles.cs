using System.ComponentModel.DataAnnotations;
using System.Text.Json;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Bulk;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Roles.Audit;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

public sealed class BulkDeleteStaffRolesBody {
	// Request payload intentionally holds JsonElement because API contract uses an
	// untyped array for compatibility with current bulk request patterns.
	[Required]
	public JsonElement RoleIds { get; init; }
}

public sealed class BulkDeleteStaffRolesBodyValidator
	: BulkGuidIdsValidator<BulkDeleteStaffRolesBody> {
	public BulkDeleteStaffRolesBodyValidator()
		: base(x => x.RoleIds, "roleIds", "roleId") {
	}
}

public sealed class BulkDeleteStaffRoles {
	// Handles one bulk request for multiple staff role IDs and returns a
	// batched success/failure count response, never throwing per-item.
	public static Task<Ok<BulkRoleActionResult>> Handle(
		[FromBody] BulkDeleteStaffRolesBody body,
		[FromServices] IStaffRoleAsStaffService roleAsStaffService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<BulkDeleteStaffRoles> logger,
		CancellationToken cancellationToken = default
	) {
		// Staff role bulk delete is staff-only and relies on auth context; resolve the
		// principal before the mutation, as this handler always did.
		_ = authContext.GetRequiredStaffAccount();

		return BulkActionRunner.RunAsync(
			body.RoleIds,
			new BulkActionOptions<BulkRoleActionResult, BulkRoleActionResult>(
				Operation: (roleIds, token) =>
					roleAsStaffService.BulkDeleteStaffRolesAsync(
						new BulkDeleteStaffRolesArgs(RoleIds: roleIds), token),
				CompletedLogTemplate:
					"Bulk delete staff roles completed: {Succeeded} succeeded, {Failed} failed",
				SelectSucceededIds: (result, requestedIds) => BulkSucceededIds.ExceptFailed(
					requestedIds, result.FailedItems, item => item.RoleId),
				WriteAuditAsync: BulkActionAudits.Single<BulkRoleActionResult>(
					RoleAuditActions.Staff.Role.Bulk.Deleted,
					(result, requestedIds, _) => new {
						RequestedCount = requestedIds.Count,
						result.SucceededCount,
						result.FailedCount,
						RoleIds = requestedIds,
						FailedItems = result.FailedItems
					}
				),
				BuildResponse: result => result
			),
			auditLogService,
			authContext,
			logger,
			cancellationToken
		);
	}
}
