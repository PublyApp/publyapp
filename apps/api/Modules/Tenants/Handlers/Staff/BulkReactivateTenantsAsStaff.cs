using System.Text.Json;

using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Modules.AuditLogs.Entities;
using PublyApp.Api.Modules.AuditLogs.Services;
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
	public static Task<Results<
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
		return TenantBulkActionRunner.RunAsync(
			body.TenantIds,
			new TenantBulkActionOptions(
				Operation: tenantService.BulkReactivateAsync,
				CompletedLogTemplate:
					"Bulk reactivate completed: {Succeeded} succeeded, {Failed} failed",
				AuditAction: AuditActions.TenantBulkReactivated,
				AuditFailureLogTemplate:
					"Failed to write audit logs for tenant bulk reactivate by staff user {UserId}",
				BuildAuditDetails: result => new {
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
