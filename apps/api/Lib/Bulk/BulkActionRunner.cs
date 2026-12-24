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
	IRequestAuthContext AuthContext, IAuditLogService AuditLogService, ILogger Logger
);

internal sealed record BulkActionOptions<TResult, TResponse>(
	Func<IReadOnlyList<Guid>, CancellationToken, Task<TResult>> Operation,
	string? CompletedLogTemplate,
	Func<TResult, IReadOnlyList<Guid>, IReadOnlyList<Guid>> SelectSucceededIds,
	// Runs after the save: build it with BulkActionAudits, an exception here becomes a 500.
	Func<BulkActionContext<TResult>, Task> WriteAuditAsync, Func<TResult, TResponse> BuildResponse
);

/// <summary>
/// Logs the best-effort audit-write failure of a per-target bulk audit. Injected as a
/// strategy because each action keeps its own level and literal template.
/// </summary>
internal delegate void BulkAuditFailureLogAction(
	ILogger logger, Exception exception, Guid actorUserId, int succeededCount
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

		var completedLogTemplate = options.CompletedLogTemplate;
		if (completedLogTemplate is not null && logger.IsEnabled(LogLevel.Information)) {
			logger.LogInformation(
				completedLogTemplate, result.SucceededCount, result.FailedCount);
		}

		await options.WriteAuditAsync(
			new(
				result, requestedIds, options.SelectSucceededIds(result, requestedIds),
				authContext, auditLogService, logger));

		return TypedResults.Ok(options.BuildResponse(result));
	}
}

internal static class BulkActionAudits {
	public static Func<BulkActionContext<TResult>, Task> Single<TResult>(
		string action,
		Func<TResult, IReadOnlyList<Guid>, IReadOnlyList<Guid>, object?> buildDetails
	) where TResult : IBulkActionResult {
		return async context => {
			var account = context.AuthContext.GetRequiredStaffAccount();
			await BulkActionAudits.WriteBestEffortAsync(
				context.AuditLogService,
				new CreateAuditLogArgs(
					account.UserId,
					action,
					null,
					buildDetails(context.Result, context.RequestedIds, context.SucceededIds)
				),
				context.Logger
			);
		};
	}

	public static Func<BulkActionContext<TResult>, Task> PerTarget<TResult>(
		string action,
		BulkAuditFailureLogAction logAuditFailure,
		Func<TResult, object?> buildDetails
	) where TResult : IBulkActionResult {
		return async context => {
			var account = context.AuthContext.AccountStaff;
			if (account is null) {
				return;
			}
			await BulkActionAudits.WriteManyBestEffortAsync(
				context.AuditLogService,
				account.UserId,
				action,
				context.SucceededIds,
				_ => buildDetails(context.Result),
				logAuditFailure,
				context.Logger
			);
		};
	}

	/// <summary>
	/// One audit entry, best-effort. The action is already saved when its audit runs, so a
	/// failure is logged and swallowed instead of turning it into a 500 that invites a retry.
	/// The write gets <see cref="CancellationToken.None"/>: a closed tab must not drop the trace.
	/// </summary>
	public static async Task WriteBestEffortAsync(
		IAuditLogService auditLogService,
		CreateAuditLogArgs args,
		ILogger logger
	) {
		try {
			await auditLogService.LogAsync(args, CancellationToken.None);
		} catch (Exception ex) {
			logger.LogError(
				ex,
				"Failed to write the audit entry {Action} of a saved action, actor {ActorUserId}",
				args.Action,
				args.UserId
			);
		}
	}

	/// <summary>
	/// One audit row per succeeded target, best-effort: an audit failure is logged
	/// through the caller's own level and literal template, never surfaced to the user.
	/// </summary>
	public static async Task WriteManyBestEffortAsync(
		IAuditLogService auditLogService,
		Guid actorUserId,
		string action,
		IReadOnlyList<Guid> targetIds,
		Func<Guid, object?> buildDetails,
		BulkAuditFailureLogAction logAuditFailure,
		ILogger logger
	) {
		if (targetIds.Count == 0) {
			return;
		}
		try {
			await auditLogService.LogManyAsync(
				targetIds.Select(targetId => new CreateAuditLogArgs(
					actorUserId, action, targetId, buildDetails(targetId)
				)).ToList(),
				CancellationToken.None
			);
		} catch (Exception ex) {
			logAuditFailure(logger, ex, actorUserId, targetIds.Count);
		}
	}
}
