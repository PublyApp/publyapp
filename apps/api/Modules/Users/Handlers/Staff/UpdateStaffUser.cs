using System.Text.Json;

using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Users.Services;
using PublyApp.Api.Modules.Users.Validation;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public class UpdateStaffUserBody {
	// NOTE: This is the "general details" PATCH endpoint for a staff user.
	// High-risk identity operations (email changes) and lifecycle operations (suspend/reactivate)
	// are intentionally handled by dedicated endpoints so they can be permission-gated and audited
	// more explicitly than a generic patch.
	public JsonElement LastName { get; init; }
	public JsonElement FirstName { get; init; }
	public JsonElement AvatarUrl { get; init; }

	public PatchField<string?> GetFirstName() {
		return this.FirstName.ToPatchString(nameof(this.FirstName));
	}

	public PatchField<string?> GetLastName() {
		return this.LastName.ToPatchString(nameof(this.LastName));
	}

	public PatchField<string?> GetAvatarUrl() {
		return this.AvatarUrl.ToPatchString(nameof(this.AvatarUrl));
	}

	/// <summary>A PATCH that names no field asks for no work.</summary>
	public bool IsEmpty() {
		return !this.GetFirstName().IsPresent
			&& !this.GetLastName().IsPresent
			&& !this.GetAvatarUrl().IsPresent;
	}
}

public class UpdateStaffUserBodyValidator
	: AbstractValidator<UpdateStaffUserBody> {
	public UpdateStaffUserBodyValidator() {
		this.RuleFor(x => x.LastName)
			.MustBePatchFieldString(
				"LastName",
				UserValidationRules.LastNameMaxLength
			);

		this.RuleFor(x => x.FirstName)
			.MustBePatchFieldString(
				"FirstName",
				UserValidationRules.FirstNameMaxLength
			);

		this.RuleFor(x => x.AvatarUrl)
			.MustBePatchFieldUrl(
				"AvatarUrl",
				UserValidationRules.AvatarUrlMaxLength
			);

	}
}

public sealed class UpdateStaffUser {
	public static async Task<
		Results<
			Ok<GetStaffUserByIdResult>,
			AppBadRequestHttpResult,
			AppNotFoundHttpResult,
			AppInternalServerErrorHttpResult,
			AppForbiddenHttpResult
		>
	> Handle(
		[FromRoute] string userId,
		[FromBody] UpdateStaffUserBody body,
		[FromServices] IStaffUserCoreService staffUserCoreService,
		[FromServices] IStaffTargetGuard targetGuard,
		[FromServices] IRequestAuthContext authContext,
		ILogger<UpdateStaffUser> logger,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(userId, out var userIdGuid)) {
			if (logger.IsEnabled(LogLevel.Debug)) {
				logger.LogDebug(
					"Invalid user id: {@LogData}",
					new { UserId = userId }
				);
			}

			return TypedProblems.BadRequest(
				"Invalid user ID",
				ResponseKeys.MalformedId
			);
		}

		var actorUserId = authContext.GetRequiredStaffAccount().UserId;
		if (await targetGuard.IsRefusedAsync(actorUserId, userIdGuid, cancellationToken)) {
			return TypedProblems.Forbidden(StaffTargetGuard.RefusalMessage, ResponseKeys.FullAccessAccountProtected);
		}

		var firstName = body.GetFirstName();
		var lastName = body.GetLastName();
		var avatarUrl = body.GetAvatarUrl();
		if (body.IsEmpty()) {
			// PATCH-like endpoint: an empty request means the client sent no work.
			return TypedProblems.BadRequest(
				"No fields to update",
				ResponseKeys.BadRequest
			);
		}

		var updateUserDocument = new UpdateUserDocument {
			LastName = lastName,
			FirstName = firstName,
			AvatarUrl = avatarUrl,
		};

		var result =
			await staffUserCoreService.UpdateStaffUserByIdAsync(
				userIdGuid,
				updateUserDocument,
				cancellationToken
			);

		if (result is UpdateUserByIdResult.UserNotFound) {
			if (logger.IsEnabled(LogLevel.Debug)) {
				logger.LogDebug(
					"User not found: {@LogData}",
					new { UserId = userIdGuid }
				);
			}

			return TypedProblems.NotFound(
				"User not found",
				ResponseKeys.NotFound
			);
		}

		if (result is UpdateUserByIdResult.UserAccountNotFound) {
			if (logger.IsEnabled(LogLevel.Debug)) {
				logger.LogDebug(
					"User account not found: {@LogData}",
					new { UserId = userIdGuid }
				);
			}

			return TypedProblems.NotFound(
				"User account not found",
				ResponseKeys.NotFound
			);
		}

		if (result is UpdateUserByIdResult.UpdateFailed updateFailed) {
			if (logger.IsEnabled(LogLevel.Error)) {
				// ErrorMessage is already redacted at its source (StaffUserCoreService, via
				// JobErrorSanitizer.Describe) — it carries no raw exception text (finding F3).
				// This event sets no LogEvent.Exception, so keep ErrorMessage pre-sanitized.
				logger.LogError(
					"Failed to update staff member: {@LogData}",
					new { UserId = userIdGuid, ErrorMessage = updateFailed.ErrorMessage }
				);
			}

			return TypedProblems.InternalServerError(
				"Failed to update staff member",
				ResponseKeys.FailedToUpdateStaffUser
			);
		}

		if (result is not UpdateUserByIdResult.Success
			success
		) {
			throw new InvalidOperationException(
				"Unhandled UpdateUserByIdResult type: "
				+ $"{result.GetType().Name}"
			);
		}

		var userData = success.UserData;
		return TypedResults.Ok(
			new GetStaffUserByIdResult {
				Id = userData.User.GetRequiredId(),
				Email = userData.User.Email,
				LastName = userData.User.LastName,
				FirstName = userData.User.FirstName,
				AvatarUrl = userData.User.AvatarUrl,
				IsFullAccess = userData.IsFullAccess,
				CanBeChanged = true, // the guard has just let this caller through
				Roles = userData.Roles,
				Status = userData.User.Status,
			}
		);
	}
}
