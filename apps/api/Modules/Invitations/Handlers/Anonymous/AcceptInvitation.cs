using System.Text.Json;

using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Auth.Audit;
using PublyApp.Api.Modules.Auth.Services;
using PublyApp.Api.Modules.Auth.Utils;
using PublyApp.Api.Modules.Invitations.Audit;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Invitations.Services;
using PublyApp.Api.Modules.Users.Services;
using PublyApp.Api.Modules.Users.Validation;

using UserEntity = PublyApp.Api.Modules.Users.Entities.User;

namespace PublyApp.Api.Modules.Invitations.Handlers.Anonymous;

public record AcceptInvitationBody {
	public JsonElement FirstName { get; init; }
	public JsonElement LastName { get; init; }
	public JsonElement Password { get; init; }
	public JsonElement? UseExistingAccount { get; init; }
}

public record InvitationAccepted {
	public required Guid UserId { get; init; }
	public Guid? TenantId { get; init; }
	public required string SessionToken { get; init; }
	public required DateTime SessionExpiresAt { get; init; }
	public required double SessionExpiresInMs { get; init; }
}

public class AcceptInvitationBodyValidator
	: AbstractValidator<AcceptInvitationBody> {
	public AcceptInvitationBodyValidator() {
		this.When(
			x => !x.UseExistingAccount.GetValueAsBoolean(),
			() => {
				this.RuleFor(x => x.FirstName)
					.MustBeRequiredString(
						"FirstName",
						UserValidationRules.FirstNameMaxLength
					);

				this.RuleFor(x => x.LastName)
					.MustBeRequiredString(
						"LastName",
						UserValidationRules.LastNameMaxLength
					);

				this.RuleFor(x => x.Password)
					.MustBeRequiredPassword();
			}
		);
	}
}

public sealed class AcceptInvitation {
	public static async Task<Results<
		Ok<InvitationAccepted>,
		AppNotFoundHttpResult,
		AppBadRequestHttpResult,
		AppConflictHttpResult
	>> Handle(
		[FromRoute] string token,
		[FromBody] AcceptInvitationBody body,
		HttpContext httpContext,
		[FromServices] IInvitationQueryService invitationQueryService,
		[FromServices] IInvitationAcceptanceService invitationAcceptanceService,
		[FromServices] IInvitationService invitationService,
		[FromServices] ISessionService sessionService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IAccountService accountService,
		[FromServices] ILogger<AcceptInvitation> logger,
		CancellationToken cancellationToken = default
	) {
		var useExistingAccount = body.UseExistingAccount.GetValueAsBoolean();

		// Validate invitation
		var invitation = await invitationQueryService.GetInvitationByTokenAsync(
			token,
			cancellationToken
		);

		if (invitation is null) {
			return TypedProblems.NotFound("Invitation not found", ResponseKeys.NotFound);
		}

		// Check if user already exists
		var userExists = await invitationService.UserExistsAsync(
			invitation.Email,
			cancellationToken
		);

		try {
			if (!userExists) {
				return await AcceptInvitation._AcceptNewUserAsync(
					invitation, body, invitationAcceptanceService, sessionService, auditLogService,
					cancellationToken
				);
			}

			return useExistingAccount
				? await AcceptInvitation._AcceptWithExistingAccountAsync(
					invitation, httpContext, invitationAcceptanceService, sessionService,
					auditLogService, accountService, logger, cancellationToken
				)
				: await AcceptInvitation._RefuseExistingUserAsync(
					invitation, accountService, cancellationToken
				);
		} catch (TenantSeatLimitReachedException full) {
			return TypedProblems.BadRequest(
				full.Message,
				ResponseKeys.TenantSeatLimitReached,
				extensions: new Dictionary<string, object?> { ["limit"] = full.Limit }
			);
		} catch (InvitationNoLongerPendingException) {
			// A revoke won the race after the pending check above: same answer as a revoked link.
			return TypedProblems.NotFound("Invitation not found", ResponseKeys.NotFound);
		} catch (DbUpdateException ex) when (PostgresErrors.IsUniqueViolationOnTable(ex, "users")) {
			// The user was created after the existence check above: same answer as an existing one.
			return await AcceptInvitation._RefuseExistingUserAsync(
				invitation, accountService, cancellationToken
			);
		}
	}

	// The invitee already has an account and chose to keep it: the caller's own
	// session proves who they are, and the invitation joins that account to the tenant.
	private static async Task<Results<
		Ok<InvitationAccepted>,
		AppNotFoundHttpResult,
		AppBadRequestHttpResult,
		AppConflictHttpResult
	>>
	_AcceptWithExistingAccountAsync(
		Invitation invitation,
		HttpContext httpContext,
		IInvitationAcceptanceService invitationAcceptanceService,
		ISessionService sessionService,
		IAuditLogService auditLogService,
		IAccountService accountService,
		ILogger logger,
		CancellationToken cancellationToken
	) {
		if (invitation.Scope != InvitationScope.Tenant) {
			return TypedProblems.BadRequest(
				"Only tenant invitations can be accepted with an existing account",
				ResponseKeys.BadRequest
			);
		}

		var sessionToken = httpContext
			.Request
			.Headers[AppEnvironment.Instance.SESSION_TOKEN_HEADER_KEY]
			.FirstOrDefault();

		if (string.IsNullOrWhiteSpace(sessionToken)) {
			return TypedProblems.BadRequest(
				"Session token is required to accept an invitation with an existing account",
				ResponseKeys.InvitationSessionEnded
			);
		}

		var sessionData = await sessionService.GetSessionByToken(
			sessionToken,
			cancellationToken
		);

		if (sessionData is null) {
			return TypedProblems.BadRequest(
				"Session token is invalid or expired",
				ResponseKeys.InvitationSessionEnded
			);
		}

		if (!invitation.IsAddressedTo(sessionData.User.Email)) {
			return TypedProblems.BadRequest(
				"Invitation email does not match authenticated user",
				ResponseKeys.InvitationEmailMismatch
			);
		}

		var conflict = await AcceptInvitation._FindMembershipConflictAsync(
			invitation, sessionData.User.GetRequiredId(), accountService, cancellationToken
		);
		if (conflict is not null) {
			return conflict;
		}

		UserEntity? existingUser;
		try {
			existingUser = await AcceptInvitation._TryAcceptForExistingUserAsync(
				invitation, sessionData.User.GetRequiredId(), invitationAcceptanceService, logger,
				cancellationToken
			);
		} catch (Exception ex) when (
			ex is InvitationNoLongerPendingException or TenantSeatLimitReachedException
		) {
			// Staff linking the person revokes their invitation and can take the last place: say
			// they are a member already.
			conflict = await AcceptInvitation._FindMembershipConflictAsync(
				invitation, sessionData.User.GetRequiredId(), accountService, cancellationToken
			);
			if (conflict is null) {
				throw;
			}

			return conflict;
		}

		if (existingUser is null) {
			return TypedProblems.BadRequest(
				"Failed to accept invitation",
				ResponseKeys.BadRequest
			);
		}

		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: existingUser.GetRequiredId(),
				Action: InvitationAuditActions.Tenant.Invitation.Accepted,
				TargetId: invitation.GetRequiredId(),
				Details: new {
					Email = invitation.Email,
					TenantId = invitation.TenantId,
					RoleIds = invitation.RoleIds,
					AcceptedWithExistingAccount = true
				}
			),
			cancellationToken
		);

		return TypedResults.Ok(new InvitationAccepted {
			UserId = existingUser.GetRequiredId(),
			TenantId = invitation.TenantId,
			SessionToken = sessionData.Session.Token,
			SessionExpiresAt = sessionData.Session.ExpiresAt,
			SessionExpiresInMs =
				(sessionData.Session.ExpiresAt - DateTime.UtcNow).TotalMilliseconds
		});
	}

	// Business rule: staff and tenant/project accounts are mutually exclusive, and a
	// user cannot join the same tenant twice.
	private static async Task<Results<
		Ok<InvitationAccepted>,
		AppNotFoundHttpResult,
		AppBadRequestHttpResult,
		AppConflictHttpResult
	>?>
	_FindMembershipConflictAsync(
		Invitation invitation,
		Guid userId,
		IAccountService accountService,
		CancellationToken cancellationToken
	) {
		var hasStaffAccount = await accountService.HasStaffAccountAsync(userId, cancellationToken);
		if (hasStaffAccount) {
			return TypedProblems.BadRequest(
				"This user already has a staff account. Staff and tenant/project accounts are mutually exclusive.",
				ResponseKeys.UserHasStaffAccount
			);
		}

		if (invitation.TenantId is not Guid tenantId) {
			return null;
		}

		var hasTenantAccount = await accountService.HasTenantAccountAsync(
			userId,
			tenantId,
			cancellationToken
		);
		if (!hasTenantAccount) {
			return null;
		}

		return TypedProblems.Conflict(
			"User is already member of tenant",
			ResponseKeys.UserAlreadyMemberOfTenant
		);
	}

	// Null when the acceptance was refused (logged); the caller answers 400.
	private static async Task<UserEntity?> _TryAcceptForExistingUserAsync(
		Invitation invitation,
		Guid userId,
		IInvitationAcceptanceService invitationAcceptanceService,
		ILogger logger,
		CancellationToken cancellationToken
	) {
		try {
			return await invitationAcceptanceService.AcceptTenantInvitationForExistingUserAsync(
				invitation,
				userId,
				cancellationToken
			);
		} catch (InvalidOperationException ex) {
			if (logger.IsEnabled(LogLevel.Warning)) {
				var (description, stack) = JobErrorSanitizer.DescribeForLog(ex);
				logger.LogWarning(
					"Failed to accept invitation {InvitationId} for existing user "
					+ "{UserId}: {ExceptionDescription} {ExceptionStack}",
					invitation.GetRequiredId(),
					userId,
					description,
					stack
				);
			}

			return null;
		}
	}

	// The email already has an account but the caller did not choose to keep it:
	// invitations are for new users, so refuse with the most specific cause.
	private static async Task<AppBadRequestHttpResult> _RefuseExistingUserAsync(
		Invitation invitation,
		IAccountService accountService,
		CancellationToken cancellationToken
	) {
		// Check for scope conflicts to provide more specific error message
		// Business rule: staff and tenant/project accounts are mutually exclusive
		if (invitation.Scope == InvitationScope.Staff
			&& await accountService.HasTenantOrProjectAccountsByEmailAsync(
				invitation.Email, cancellationToken
			)) {
			return TypedProblems.BadRequest(
				"This user already has tenant or project accounts. Staff and tenant/project accounts are mutually exclusive.",
				ResponseKeys.UserHasTenantOrProjectAccounts
			);
		}

		if (invitation.Scope == InvitationScope.Tenant
			&& await accountService.HasStaffAccountByEmailAsync(
				invitation.Email, cancellationToken
			)) {
			return TypedProblems.BadRequest(
				"This user already has a staff account. Staff and tenant/project accounts are mutually exclusive.",
				ResponseKeys.UserHasStaffAccount
			);
		}

		// User exists but no scope conflict - still can't accept (invitations are for new users)
		return TypedProblems.BadRequest(
			"User already exists",
			ResponseKeys.UserAlreadyExists
		);
	}

	private static async Task<Results<
		Ok<InvitationAccepted>,
		AppNotFoundHttpResult,
		AppBadRequestHttpResult,
		AppConflictHttpResult
	>>
	_AcceptNewUserAsync(
		Invitation invitation,
		AcceptInvitationBody body,
		IInvitationAcceptanceService invitationAcceptanceService,
		ISessionService sessionService,
		IAuditLogService auditLogService,
		CancellationToken cancellationToken
	) {
		// Extract values after validation
		var firstName = body.FirstName.GetValueAsString();
		var lastName = body.LastName.GetValueAsString();
		var password = body.Password.GetValueAsString();
		var passwordHash = PasswordUtils.HashPassword(password);

		// Call appropriate service based on invitation scope
		var user = invitation.Scope switch {
			InvitationScope.Staff => await invitationAcceptanceService.AcceptStaffInvitationAsync(
				new AcceptStaffInvitationArgs(
					Invitation: invitation,
					FirstName: firstName,
					LastName: lastName,
					PasswordHash: passwordHash
				),
				cancellationToken
			),
			InvitationScope.Tenant => await invitationAcceptanceService.AcceptTenantInvitationAsync(
				new AcceptTenantInvitationArgs(
					Invitation: invitation,
					FirstName: firstName,
					LastName: lastName,
					PasswordHash: passwordHash
				),
				cancellationToken
			),
			InvitationScope.Project => throw AcceptInvitation._UnsupportedScope(invitation.Scope),
			_ => throw AcceptInvitation._UnsupportedScope(invitation.Scope),
		};

		var session = await sessionService.CreateSessionForUser(
			user,
			cancellationToken
		);

		// Log with appropriate audit action based on scope
		var isStaff = invitation.Scope == InvitationScope.Staff;
		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: user.GetRequiredId(),
				Action: isStaff
					? InvitationAuditActions.Invitation.Accepted
					: InvitationAuditActions.Tenant.Invitation.Accepted,
				TargetId: invitation.GetRequiredId(),
				Details: new {
					Email = invitation.Email,
					TenantId = isStaff ? null : invitation.TenantId,
					RoleIds = invitation.RoleIds,
				}
			),
			cancellationToken
		);

		// Accepting the invitation just minted the session the user lands in,
		// so it is also their first sign-in: count it like PasswordLogin does.
		// (The existing-account path reuses the caller's session, so it
		// is not a new sign-in.)
		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: user.GetRequiredId(),
				Action: AuthAuditActions.Auth.Login.Succeeded
			),
			cancellationToken
		);

		return TypedResults.Ok(new InvitationAccepted {
			UserId = user.GetRequiredId(),
			TenantId = invitation.TenantId,
			SessionToken = session.Token,
			SessionExpiresAt = session.ExpiresAt,
			SessionExpiresInMs = (session.ExpiresAt - DateTime.UtcNow).TotalMilliseconds
		});
	}

	private static InvalidOperationException _UnsupportedScope(InvitationScope scope) {
		return new InvalidOperationException($"Unsupported invitation scope: {scope}");
	}
}
