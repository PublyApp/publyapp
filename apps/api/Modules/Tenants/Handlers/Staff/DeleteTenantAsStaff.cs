using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Tenants.Audit;
using PublyApp.Api.Modules.Tenants.Services;

namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

public sealed class DeleteTenantAsStaff {
	public static async Task<Results<
		Ok<ApiResponse>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult
	>> Handle(
		[FromRoute] string tenantId,
		[FromServices] ITenantAsStaffService tenantService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<DeleteTenantAsStaff> logger,
		CancellationToken cancellationToken = default
	) {
		return await TenantLifecycleActionRunner.RunAsync(
			tenantId,
			new TenantLifecycleActionOptions(
				"delete",
				TenantAuditActions.Tenant.Deleted,
				"Tenant deleted successfully",
				ResponseKeys.TenantDeletedSuccess,
				async (id, ct) => await tenantService.DeleteTenantAsync(id, ct) switch {
					DeleteTenantResult.Success success =>
						new TenantLifecycleOutcome.Success(success.Tenant),
					DeleteTenantResult.NotFound =>
						new TenantLifecycleOutcome.NotFound(),
					DeleteTenantResult.NotSuspended =>
						new TenantLifecycleOutcome.Refused(
							"Only suspended tenants can be deleted",
							ResponseKeys.TenantNotSuspendedCannotDelete
						),
					var unknown => throw new InvalidOperationException(
						$"Unknown delete tenant result: {unknown.GetType().Name}"
					),
				}
			),
			auditLogService,
			authContext,
			logger,
			cancellationToken
		);
	}
}
