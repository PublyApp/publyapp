using System.Text.Json;

using Microsoft.AspNetCore.Http.HttpResults;

using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Modules.AuditLogs.Services;

namespace PublyApp.Api.Lib.Bulk;

internal interface IBulkActionResult {
	int SucceededCount { get; }
	int FailedCount { get; }
}

internal sealed record BulkActionContext<TResult>(
	TResult Result, IReadOnlyList<Guid> RequestedIds, IReadOnlyList<Guid> SucceededIds,
	IRequestAuthContext AuthContext, IAuditLogService AuditLogService, ILogger Logger,
	CancellationToken CancellationToken
);

internal sealed record BulkActionOptions<TResult, TResponse>(
	Func<IReadOnlyList<Guid>, CancellationToken, Task<TResult>> Operation,
	string CompletedLogTemplate,
	Func<TResult, IReadOnlyList<Guid>, IReadOnlyList<Guid>> SelectSucceededIds,
	Func<BulkActionContext<TResult>, Task> WriteAuditAsync, Func<TResult, TResponse> BuildResponse
);

internal static class BulkActionRunner {
	public static async Task<Ok<TResponse>> RunAsync<TResult, TResponse>(
		JsonElement idsElement,
		BulkActionOptions<TResult, TResponse> options,
		IAuditLogService auditLogService,
		IRequestAuthContext authContext,
		ILogger logger,
		CancellationToken cancellationToken
	) where TResult : IBulkActionResult {
		var requestedIds = idsElement.ToGuidArray().Distinct().ToList();
		var result = await options.Operation(requestedIds, cancellationToken);

		if (logger.IsEnabled(LogLevel.Information)) {
			logger.LogInformation(
				options.CompletedLogTemplate, result.SucceededCount, result.FailedCount);
		}

		await options.WriteAuditAsync(new(
			result, requestedIds, options.SelectSucceededIds(result, requestedIds),
			authContext, auditLogService, logger, cancellationToken));

		return TypedResults.Ok(options.BuildResponse(result));
	}
}

internal static class BulkActionAudits {
	public static Func<BulkActionContext<TResult>, Task> Single<TResult>(
		string action,
		Func<TResult, IReadOnlyList<Guid>, IReadOnlyList<Guid>, object> buildDetails
	) where TResult : IBulkActionResult {
		return async context => {
			var account = context.AuthContext.GetRequiredStaffAccount();
			await context.AuditLogService.LogAsync(new(
				account.UserId, action, null,
				buildDetails(context.Result, context.RequestedIds, context.SucceededIds)
			), context.CancellationToken);
		};
	}

	public static Func<BulkActionContext<TResult>, Task> PerTarget<TResult>(
		string action,
		string failureLogTemplate,
		Func<TResult, object> buildDetails
	) where TResult : IBulkActionResult {
		return async context => {
			var account = context.AuthContext.AccountStaff;
			if (account is null || context.SucceededIds.Count == 0) {
				return;
			}
			try {
				await context.AuditLogService.LogManyAsync(
					context.SucceededIds.Select(targetId => new CreateAuditLogArgs(
						account.UserId, action, targetId, buildDetails(context.Result)
					)).ToList(),
					context.CancellationToken
				);
			} catch (Exception ex) {
				context.Logger.LogWarning(ex, failureLogTemplate, account.UserId);
			}
		};
	}
}
