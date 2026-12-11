using System.Text.Json;

using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Bulk;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Tenants.Audit;
using PublyApp.Api.Modules.Tenants.Services;

namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

public record BulkReactivateTenantsAsStaffBody {
	public JsonElement TenantIds { get; init; }
}

public class BulkReactivateTenantsAsStaffBodyValidator
	: BulkGuidIdsValidator<BulkReactivateTenantsAsStaffBody> {
	public BulkReactivateTenantsAsStaffBodyValidator()
		: base(
			x => x.TenantIds,
			"TenantIds",
			"tenant ID",
			cascadeMode: CascadeMode.Stop
		) {
	}
}

public sealed class BulkReactivateTenantsAsStaff {
	public static async Task<Results<
		Ok<BulkTenantActionResult>,
		AppBadRequestHttpResult
	>> Handle(
		[FromBody] BulkReactivateTenantsAsStaffBody body,
		[FromServices] ITenantAsStaffService tenantService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<BulkReactivateTenantsAsStaff> logger,
		CancellationToken cancellationToken = default
	) {
		return await BulkActionRunner.RunAsync(
			body.TenantIds,
			TenantBulkActionOptions.Create(
				tenantService.BulkReactivateAsync,
				"Bulk reactivate completed: {Succeeded} succeeded, {Failed} failed",
				TenantAuditActions.Tenant.Bulk.Reactivated,
				"Failed to write audit logs for tenant bulk reactivate by staff user {UserId}",
				result => new {
					Count = result.SucceededCount,
					FailedCount = result.FailedCount
				}
			),
			auditLogService,
			authContext,
			logger,
			cancellationToken
		);
	}
}
