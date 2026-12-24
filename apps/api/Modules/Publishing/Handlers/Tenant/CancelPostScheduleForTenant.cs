using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Publishing.Audit;
using PublyApp.Api.Modules.Publishing.Services;

namespace PublyApp.Api.Modules.Publishing.Handlers.Tenant;

public sealed class CancelPostScheduleForTenant {
	public static async Task<Results<
		Ok<ApiResponse>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult
	>> Handle(
		[FromRoute] string postId,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IPublicationService publicationService,
		[FromServices] IPublicationStatusTransitionService transitions,
		[FromServices] IAuditLogService auditLogService,
		CancellationToken cancellationToken = default
	) {
		if (!Guid.TryParse(authContext.TenantId, out var tenantId)) {
			throw new InvalidOperationException(
				$"{nameof(authContext.TenantId)} is not a GUID"
			);
		}

		var account = authContext.GetRequiredTenantAccount();

		if (!Guid.TryParse(postId, out var postIdGuid)) {
			// Repo rule: malformed id -> 400, absent entity -> 404. Same contract as
			// SchedulePostForTenant and EditPostScheduleForTenant.
			return TypedProblems.BadRequest(
				"Invalid postId",
				ResponseKeys.MalformedId
			);
		}

		// #2886: a row whose earlier write may be online is parked for review first (guarded, one
		// transaction), so the cancel below never deletes its journal.
		var parked = await transitions.ParkUnresolvedScheduledAsync(
			new ParkUnresolvedScheduledArgs(postIdGuid, tenantId),
			cancellationToken
		);
		var result = await publicationService.CancelScheduleAsync(
			new CancelPostScheduleArgs(
				tenantId,
				postIdGuid,
				account.UserId
			),
			cancellationToken
		);

		if (result is null) {
			return TypedProblems.NotFound(
				"Post not found",
				ResponseKeys.NotFound
			);
		}

		if (parked.Count > 0 && result.DeletedCount == 0) {
			// The service audits only what it deleted; a cancel that only parks leaves its own trace.
			await auditLogService.LogAsync(
				new CreateAuditLogArgs(
					UserId: account.UserId,
					Action: PublishingAuditActions.Publication.Schedule.Cancelled,
					TargetId: postIdGuid,
					Details: new {
						TenantId = tenantId,
						PostId = postIdGuid,
						DeletedCount = 0,
						ParkedCount = parked.Count,
					}
				),
				cancellationToken
			);
		}

		if (parked.Count > 0) {
			return TypedResults.Ok(ApiResponse.Create(
				$"Cancelled {result.DeletedCount} scheduled publication(s); {parked.Count} may already be "
					+ "online and stay in review.",
				ResponseKeys.PostScheduleCancelKeptForReview
			));
		}

		if (result.DeletedCount == 0) {
			return TypedResults.Ok(ApiResponse.Create(
				"No scheduled publications to cancel",
				ResponseKeys.PostScheduleCancelNoop
			));
		}

		var message = result.KeptCount > 0
			? $"Cancelled {result.DeletedCount} scheduled publication(s); "
				+ $"{result.KeptCount} kept (publishing or already published)."
			: $"Cancelled {result.DeletedCount} scheduled publication(s).";

		return TypedResults.Ok(ApiResponse.Create(
			message,
			ResponseKeys.PostScheduleCancelledSuccess
		));
	}
}
