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

public record BulkSuspendTenantsAsStaffBody {
	public JsonElement TenantIds { get; init; }
	public JsonElement? Reason { get; init; }
}

public class BulkSuspendTenantsAsStaffBodyValidator
	: BulkGuidIdsValidator<BulkSuspendTenantsAsStaffBody> {
	public BulkSuspendTenantsAsStaffBodyValidator()
		: base(
			x => x.TenantIds,
			"TenantIds",
			"tenant ID",
			cascadeMode: CascadeMode.Stop
		) {
		this.RuleFor(x => x.Reason)
			.MustBeNullableStringWithMaxLength("Reason", 500);
	}
}

public sealed class BulkSuspendTenantsAsStaff {
	public static Task<Results<
		Ok<BulkTenantActionResult>,
		AppBadRequestHttpResult
	>> Handle(
		[FromBody] BulkSuspendTenantsAsStaffBody body,
		[FromServices] ITenantAsStaffService tenantService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<BulkSuspendTenantsAsStaff> logger,
		CancellationToken cancellationToken = default
	) {
		var reason = body.Reason?.ValueKind == JsonValueKind.String
			? body.Reason.Value.GetString()
			: null;

		return TenantBulkActionRunner.RunAsync(
			body.TenantIds,
			new TenantBulkActionOptions(
				Operation: tenantService.BulkSuspendAsync,
				CompletedLogTemplate:
					"Bulk suspend completed: {Succeeded} succeeded, {Failed} failed",
				AuditAction: AuditActions.TenantBulkSuspended,
				AuditFailureLogTemplate:
					"Failed to write audit logs for tenant bulk suspend by staff user {UserId}",
				BuildAuditDetails: result => new {
					Count = result.SucceededCount,
					FailedCount = result.FailedCount,
					Reason = reason
				}
			),
			auditLogService,
			authContext,
			logger,
			cancellationToken
		);
	}
}
