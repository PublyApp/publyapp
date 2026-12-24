using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Invitations.Services;
using PublyApp.Api.Modules.Tenants.Services;

namespace PublyApp.Api.Modules.Users.Handlers;

/// <summary>
/// HTTP problems for the refusals of <c>IInvitationService.IssueTenantInvitationAsync</c> that
/// every caller answers identically (staff and tenant self-service), so a refusal has one
/// status, one detail and one translation key wherever it is raised.
/// </summary>
public static class TenantInvitationRefusalProblems {
	public static AppValidationProblemHttpResult InvalidRoles(
		IReadOnlyList<Guid> missingRoleIds,
		TranslationKey? key = null
	) {
		return TypedProblems.ValidationProblem(
			"One or more roleIds are invalid for this tenant",
			key ?? ResponseKeys.NotFound,
			missingRoleIds.ToDictionary(
				id => id.ToString(),
				id => new[] { $"{id} is not a valid tenant role id" }
			)
		);
	}

	public static AppValidationProblemHttpResult TooManyRoles(
		IssueTenantInvitationResult.TooManyRoles refusal
	) {
		return TypedProblems.ValidationProblem(
			refusal.Reason,
			refusal.TranslationKey,
			new Dictionary<string, string[]> { ["roleIds"] = [refusal.Reason] }
		);
	}

	// The client builds the sentence from `limit` (same shape as the roles limit refusal).
	public static AppValidationProblemHttpResult SeatLimitReached(int limit) {
		var reason = TenantSeats.LimitReachedMessage(limit);
		return TypedProblems.ValidationProblem(
			reason,
			ResponseKeys.TenantSeatLimitReached,
			new Dictionary<string, string[]> { ["email"] = [reason] },
			new Dictionary<string, object?> { ["limit"] = limit }
		);
	}

	public static AppForbiddenHttpResult CannotGrantUnheldPermissions() {
		return TypedProblems.Forbidden(
			"You cannot give a role that has permissions you do not have",
			ResponseKeys.CannotGiveRoleWithUnheldPermissions
		);
	}

	public static AppBadRequestHttpResult TenantNotFound() {
		return TypedProblems.BadRequest("Tenant not found", ResponseKeys.TenantNotFound);
	}

	public static AppBadRequestHttpResult HasStaffAccount() {
		return TypedProblems.BadRequest(
			"This user already has a Staff account. Staff and Tenant accounts are mutually exclusive.",
			ResponseKeys.UserHasStaffAccount
		);
	}
}
