using System.Text.Json;

using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Invitations.Audit;
using PublyApp.Api.Modules.Invitations.Services;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Validation;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public record CreateInvitationForTenantAsStaffBody {
	// Do not mark JsonElement fields as C# required here: missing JSON properties must
	// reach FluentValidation so clients receive the repo-standard 422 validation problem.
	public JsonElement Email { get; init; }
	public JsonElement RoleIds { get; init; }
}

public record InvitationCreatedForTenant {
	public required Guid InvitationId { get; init; }
	public DateTime ExpiresAt { get; init; }
}

public class CreateInvitationForTenantAsStaffBodyValidator
	: AbstractValidator<CreateInvitationForTenantAsStaffBody> {
	public CreateInvitationForTenantAsStaffBodyValidator() {
		this.RuleFor(x => x.Email)
			.MustBeRequiredEmail();

		this.RuleFor(x => x.RoleIds)
			.SetValidator(new TenantInvitationRoleIdsValidator())
			.When(x =>
				x.RoleIds.ValueKind
					is not JsonValueKind.Undefined
					and not JsonValueKind.Null
			);

		this.RuleFor(x => x.RoleIds)
			.Custom((element, context) => {
				if (element.ValueKind != JsonValueKind.Array) {
					return;
				}

				var roleIds = element.EnumerateArray().ToList();
				var seenRoleIds = new HashSet<Guid>();
				for (var i = 0; i < roleIds.Count; i++) {
					var roleIdElement = roleIds[i];

					if (roleIdElement.ValueKind != JsonValueKind.String
						|| !roleIdElement.TryGetGuid(out var roleId)
					) {
						continue;
					}

					if (!seenRoleIds.Add(roleId)) {
						context.AddFailure(
							$"RoleIds[{i}]",
							"Duplicate roleId is not allowed"
						);
					}
				}
			});
	}
}

public sealed class CreateInvitationForTenantAsStaff {
	public static async Task<Results<
		Created<InvitationCreatedForTenant>,
		AppBadRequestHttpResult,
		AppValidationProblemHttpResult,
		AppForbiddenHttpResult
	>> Handle(
		[FromRoute] string tenantId,
		[FromBody] CreateInvitationForTenantAsStaffBody body,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IInvitationService invitationService,
		[FromServices] IAuditLogService auditLogService,
		CancellationToken cancellationToken = default
	) {
		// Validate tenantId
		if (!Guid.TryParse(tenantId, out var tenantIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid tenantId",
				ResponseKeys.MalformedId
			);
		}

		// Extract values after validation
		var email = body.Email.GetValueAsString().ToCleanEmailAddress();
		var roleIds = body.RoleIds.ToGuidArrayOrEmpty();

		var account = authContext.GetRequiredStaffAccount();
		var result = await invitationService.IssueTenantInvitationAsync(
			new IssueTenantInvitationArgs(
				Email: email,
				TenantId: tenantIdGuid,
				RoleIds: roleIds,
				Actor: RoleAssignmentActor.Staff(account.UserId)
			),
			cancellationToken
		);

		if (result is not IssueTenantInvitationResult.Success success) {
			return CreateInvitationForTenantAsStaff._MapRefusal(result);
		}
		var createdInvitation = success.Invitation;

		await auditLogService.LogTenantInvitationCreatedAsync(
			account.UserId,
			createdInvitation.GetRequiredId(),
			email,
			tenantIdGuid,
			roleIds,
			cancellationToken
		);

		return TypedResults.Created(
			(string?)null,
			new InvitationCreatedForTenant {
				InvitationId = createdInvitation.GetRequiredId(),
				ExpiresAt = createdInvitation.ExpiresAt
			}
		);
	}

	private static Results<
		Created<InvitationCreatedForTenant>,
		AppBadRequestHttpResult,
		AppValidationProblemHttpResult,
		AppForbiddenHttpResult
	> _MapRefusal(IssueTenantInvitationResult result) {
		if (result is IssueTenantInvitationResult.Forbidden) {
			return TypedProblems.Forbidden(
				"Only a full-access staff member can assign the full-access role",
				ResponseKeys.FullAccessRoleAssignmentRefused
			);
		}
		if (result is IssueTenantInvitationResult.InvalidRoles invalid) {
			return TenantInvitationRefusalProblems.InvalidRoles(invalid.MissingRoleIds);
		}
		if (result is IssueTenantInvitationResult.SeatLimitReached full) {
			return TenantInvitationRefusalProblems.SeatLimitReached(full.Limit);
		}
		if (result is IssueTenantInvitationResult.TenantNotFound) {
			return TenantInvitationRefusalProblems.TenantNotFound();
		}
		if (result is IssueTenantInvitationResult.HasStaffAccount) {
			return TenantInvitationRefusalProblems.HasStaffAccount();
		}
		if (result is IssueTenantInvitationResult.AlreadyMember) {
			return TypedProblems.BadRequest(
				"User is already member of tenant",
				ResponseKeys.UserAlreadyMemberOfTenant
			);
		}
		if (result is IssueTenantInvitationResult.PendingExists) {
			return TypedProblems.BadRequest(
				"Pending invitation exists for this tenant",
				ResponseKeys.PendingInvitationExists
			);
		}
		if (result is IssueTenantInvitationResult.TooManyRoles tooMany) {
			return TenantInvitationRefusalProblems.TooManyRoles(tooMany);
		}

		throw new InvalidOperationException(
			"Tenant invitation issuance returned an unsupported result"
		);
	}
}
