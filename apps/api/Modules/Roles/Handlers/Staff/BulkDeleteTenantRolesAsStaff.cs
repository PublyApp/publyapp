using System.ComponentModel.DataAnnotations;
using System.Text.Json;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Bulk;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Entities;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

public sealed class BulkDeleteTenantRolesBody {
	// Request payload intentionally holds JsonElement so the shared validator can
	// enforce JSON shape and max-count constraints uniformly.
	[Required]
	public JsonElement RoleIds { get; init; }
}

public sealed class BulkDeleteTenantRolesBodyValidator
	: BulkGuidIdsValidator<BulkDeleteTenantRolesBody> {
	public BulkDeleteTenantRolesBodyValidator()
		: base(x => x.RoleIds, "roleIds", "roleId") {
	}
}

public sealed class BulkDeleteTenantRolesAsStaff {
	// Handles tenant-scoped bulk deletes. Returns aggregated batch status and keeps
	// per-role failures visible to the caller.
	public static async Task<
		Results<Ok<BulkRoleActionResult>, AppBadRequestHttpResult>
	> Handle(
		[FromRoute] string tenantId,
		[FromBody] BulkDeleteTenantRolesBody body,
		[FromServices] ITenantRoleAsStaffService tenantRoleService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<BulkDeleteTenantRolesAsStaff> logger,
		CancellationToken cancellationToken = default
	) {
		// Tenant-scoped bulk delete requires staff context before the route id is
		// parsed, as this handler always did.
		_ = authContext.GetRequiredStaffAccount();

		if (!Guid.TryParse(tenantId, out var tenantIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid tenant ID",
				ResponseKeys.MalformedId
			);
		}

		return await BulkActionRunner.RunAsync(
			body.RoleIds,
			new BulkActionOptions<BulkRoleActionResult, BulkRoleActionResult>(
				Operation: (roleIds, token) =>
					tenantRoleService.BulkDeleteTenantRolesAsync(
						new BulkDeleteTenantRolesArgs(
							TenantId: tenantIdGuid,
							RoleIds: roleIds
						),
						token
					),
				CompletedLogTemplate:
					"Bulk delete tenant roles completed: {Succeeded} succeeded, {Failed} failed",
				SelectSucceededIds: (result, requestedIds) => BulkSucceededIds.ExceptFailed(
					requestedIds, result.FailedItems, item => item.RoleId),
				WriteAuditAsync: BulkActionAudits.Single<BulkRoleActionResult>(
					AuditActions.TenantRoleBulkDeleted,
					(result, requestedIds, _) => new {
						TenantId = tenantIdGuid,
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
