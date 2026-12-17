using Microsoft.AspNetCore.Http.HttpResults;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Tenants.Entities;

namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

// What a single-tenant lifecycle mutation reports back to the runner.
internal abstract record TenantLifecycleOutcome {
	public sealed record Success(Tenant Tenant) : TenantLifecycleOutcome;
	public sealed record NotFound : TenantLifecycleOutcome;
	// The tenant is in a state the action refuses (mapped to 400).
	public sealed record Refused(string Detail, TranslationKey Key) : TenantLifecycleOutcome;
}

internal sealed record TenantLifecycleActionOptions(
	// Verb used in the audit-failure log line ("delete", "restore").
	string Operation,
	string AuditAction,
	string SuccessMessage,
	TranslationKey SuccessKey,
	Func<Guid, CancellationToken, Task<TenantLifecycleOutcome>> Mutate
);

// Template method shared by the single-tenant staff lifecycle handlers
// (delete, restore): parse id -> mutate -> map 404/400 -> best-effort audit
// -> Ok. Single-item counterpart of BulkActionRunner.
internal static class TenantLifecycleActionRunner {
	public static async Task<Results<
		Ok<ApiResponse>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult
	>> RunAsync(
		string tenantId,
		TenantLifecycleActionOptions options,
		IAuditLogService auditLogService,
		IRequestAuthContext authContext,
		ILogger logger,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(tenantId, out var tenantIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid tenant ID",
				ResponseKeys.MalformedId
			);
		}

		var outcome = await options.Mutate(tenantIdGuid, cancellationToken);

		if (outcome is TenantLifecycleOutcome.NotFound) {
			return TypedProblems.NotFound(
				"Tenant not found",
				ResponseKeys.TenantNotFound
			);
		}
		if (outcome is TenantLifecycleOutcome.Refused refused) {
			return TypedProblems.BadRequest(refused.Detail, refused.Key);
		}

		var account = authContext.GetRequiredStaffAccount();

		if (outcome is not TenantLifecycleOutcome.Success success) {
			throw new InvalidOperationException(
				$"Unknown tenant {options.Operation} result: {outcome.GetType().Name}"
			);
		}

		// The mutation already committed above; audit persistence is best-effort
		// from here so it never turns an already-successful mutation into a 500
		// (round-5 API F2 — sweep of every post-commit side effect).
		try {
			await auditLogService.LogAsync(
				new CreateAuditLogArgs(
					UserId: account.UserId,
					Action: options.AuditAction,
					TargetId: tenantIdGuid,
					Details: new { TenantName = success.Tenant.Name }
				),
				cancellationToken
			);
		} catch (Exception ex) {
			logger.LogWarning(
				ex,
				"Failed to write audit log for tenant {Operation} {TenantId} by staff user {UserId}",
				options.Operation,
				tenantIdGuid,
				account.UserId
			);
		}

		return TypedResults.Ok(
			ApiResponse.Create(options.SuccessMessage, options.SuccessKey)
		);
	}
}
