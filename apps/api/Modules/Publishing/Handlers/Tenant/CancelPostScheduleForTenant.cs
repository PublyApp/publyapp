using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Publishing.Entities;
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

		// #2886: a row that may already be online is parked for review, not deleted.
		foreach (var id in result.InReviewIds) {
			await transitions.MarkPausedAsync(
				new MarkPublicationPausedArgs(
					id,
					tenantId,
					null,
					PublicationFailureCategory.NeedsReview,
					PublicationFailureReason.AlreadyMaybePublished
				),
				cancellationToken
			);
		}

		if (result.DeletedCount == 0 && result.InReviewIds.Count == 0) {
			return TypedResults.Ok(ApiResponse.Create(
				"No scheduled publications to cancel",
				ResponseKeys.PostScheduleCancelNoop
			));
		}

		var message = result.KeptCount > 0
			? $"Cancelled {result.DeletedCount} scheduled publication(s); "
				+ $"{result.KeptCount} kept (publishing, in review or already published)."
			: $"Cancelled {result.DeletedCount} scheduled publication(s).";

		return TypedResults.Ok(ApiResponse.Create(
			message,
			ResponseKeys.PostScheduleCancelledSuccess
		));
	}
}
