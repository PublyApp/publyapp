using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;

namespace PublyApp.Api.Modules.Users.Handlers.Tenant;

/// <summary>
/// HTTP problems of the tenant self-service member lifecycle routes. Every state refusal is a
/// 409 with its own cause, so the caller can tell « it is you » from « it is the last admin »
/// from « nothing to do ».
/// </summary>
public static class TenantMemberRefusalProblems {
	public static AppNotFoundHttpResult NotAMember() {
		return TypedProblems.NotFound("User not found in tenant", ResponseKeys.NotFound);
	}

	public static AppBadRequestHttpResult MalformedUserId() {
		return TypedProblems.BadRequest("Invalid userId", ResponseKeys.MalformedId);
	}

	public static AppConflictHttpResult CannotActOnYourself() {
		return TypedProblems.Conflict(
			"You cannot do this to your own account",
			ResponseKeys.CannotActOnYourself
		);
	}

	public static AppConflictHttpResult LastAdminSuspend() {
		return TypedProblems.Conflict(
			"Cannot suspend the last admin from the tenant",
			ResponseKeys.CannotSuspendLastAdmin
		);
	}

	public static AppConflictHttpResult LastAdminRemove() {
		return TypedProblems.Conflict(
			"Cannot remove the last admin from the tenant",
			ResponseKeys.CannotRemoveLastAdmin
		);
	}

	public static AppForbiddenHttpResult CannotActOnOwner() {
		return TypedProblems.Forbidden(
			"Only a member with full access can suspend or remove an owner",
			ResponseKeys.CannotActOnOwner
		);
	}

	public static AppConflictHttpResult AlreadySuspended() {
		return TypedProblems.Conflict("User is already suspended", ResponseKeys.UserSuspended);
	}

	public static AppConflictHttpResult NotSuspended() {
		return TypedProblems.Conflict(
			"User is not currently suspended",
			ResponseKeys.UserNotSuspended
		);
	}
}
