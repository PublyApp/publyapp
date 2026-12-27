using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Tenants.Audit;
using PublyApp.Api.Modules.Tenants.Services;

namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

public sealed class RestoreTenantAsStaff {
	public static async Task<Results<
		Ok<ApiResponse>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult
	>> Handle(
		[FromRoute] string tenantId,
		[FromServices] ITenantAsStaffService tenantService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<RestoreTenantAsStaff> logger,
		CancellationToken cancellationToken = default
	) {
		return await TenantLifecycleActionRunner.RunAsync(
			tenantId,
			new TenantLifecycleActionOptions(
				"restore",
				TenantAuditActions.Tenant.Restored,
				"Tenant restored successfully",
				ResponseKeys.TenantRestoredSuccess,
				async (id, ct) => await tenantService.RestoreTenantByIdForStaffAsync(id, ct) switch {
					RestoreTenantResult.Success success =>
						new TenantLifecycleOutcome.Success(success.Tenant),
					RestoreTenantResult.NotFound =>
						new TenantLifecycleOutcome.NotFound(),
					RestoreTenantResult.NotDeleted =>
						new TenantLifecycleOutcome.Refused(
							"Only deleted tenants can be restored",
							ResponseKeys.TenantNotDeletedCannotRestore
						),
					RestoreTenantResult.CodeConflict =>
						new TenantLifecycleOutcome.Refused(
							"Tenant identifier is already used by another tenant",
							ResponseKeys.TenantCodeConflictCannotRestore
						),
					var unknown => throw new InvalidOperationException(
						$"Unknown restore tenant result: {unknown.GetType().Name}"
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
