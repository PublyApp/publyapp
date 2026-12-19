using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;

namespace PublyApp.Api.Modules.Users.Handlers.Tenant;

/// <summary>HTTP problems of the tenant self-service member lifecycle routes.</summary>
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

	public static AppConflictHttpResult RolesChangedMeanwhile() {
		return TypedProblems.Conflict(
			"The member's roles changed since they were read",
			ResponseKeys.MemberRolesChanged
		);
	}

	public static AppForbiddenHttpResult CannotActOnOwner() {
		return TypedProblems.Forbidden(
			"Only a member with full access can change, suspend or remove an owner",
			ResponseKeys.CannotActOnOwner
		);
	}

	public static AppForbiddenHttpResult CannotGrantFullAccess() {
		return TypedProblems.Forbidden(
			"Only a full-access member of this tenant can assign the full-access role",
			ResponseKeys.Forbidden
		);
	}

	public static AppForbiddenHttpResult CannotGrantUnheldPermissions() {
		return TypedProblems.Forbidden(
			"You cannot give a role that has permissions you do not have",
			ResponseKeys.CannotGiveRoleWithUnheldPermissions
		);
	}

	// The roles PUT's own causes, each with a plain sentence of its own (the client builds the
	// limit from `maxRolesPerUser`).
	public static AppValidationProblemHttpResult TooManyRoles(int maxRolesPerUser) {
		var reason = $"Cannot assign more than {maxRolesPerUser} roles";
		return TypedProblems.ValidationProblem(
			"Max roles per user exceeded",
			ResponseKeys.MemberRolesLimit,
			new Dictionary<string, string[]> { ["roleIds"] = [reason] },
			new Dictionary<string, object?> { ["maxRolesPerUser"] = maxRolesPerUser }
		);
	}

	public static AppForbiddenHttpResult RolesOwnerReserved() {
		return TypedProblems.Forbidden(
			"Only a full-access member of this tenant can assign the full-access role",
			ResponseKeys.MemberRolesOwnerReserved
		);
	}

	public static AppConflictHttpResult LastAdminDemote() {
		return TypedProblems.Conflict(
			"Cannot demote the last admin from the tenant",
			ResponseKeys.CannotDemoteLastAdmin
		);
	}

	public static AppConflictHttpResult AlreadySuspended() {
		return TypedProblems.Conflict("User is already suspended", ResponseKeys.UserAlreadySuspended);
	}

	public static AppConflictHttpResult NotSuspended() {
		return TypedProblems.Conflict(
			"User is not currently suspended",
			ResponseKeys.UserNotSuspended
		);
	}
}
