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
		[FromServices] IRoleAssignmentGuard roleAssignmentGuard,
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
		var email = body.Email.GetValueAsString();
		var roleIds = body.RoleIds.ToGuidArrayOrEmpty();

		// Privilege escalation guard (#2289): inviting someone with the tenant's full-access
		// role delivers that role on acceptance, so only a full-access actor may issue it.
		if (!await roleAssignmentGuard.CanAssignRolesAsync(
			RoleAssignmentActor.Staff(authContext.GetRequiredStaffAccount().UserId),
			roleIds,
			cancellationToken
		)) {
			return TypedProblems.Forbidden(
				"Only a full-access staff member can assign the full-access role",
				ResponseKeys.Forbidden
			);
		}

		var account = authContext.GetRequiredStaffAccount();
		var result = await invitationService.IssueTenantInvitationAsync(
			new IssueTenantInvitationArgs(
				Email: email,
				TenantId: tenantIdGuid,
				RoleIds: roleIds,
				InvitedByUserId: account.UserId
			),
			cancellationToken
		);

		if (result is not IssueTenantInvitationResult.Success success) {
			return CreateInvitationForTenantAsStaff._MapRefusal(result);
		}
		var createdInvitation = success.Invitation;

		// Audit log
		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: account.UserId,
				Action: InvitationAuditActions.Invitation.Created,
				TargetId: createdInvitation.GetRequiredId(),
				Details: new {
					Email = email,
					TenantId = tenantIdGuid,
					RoleIds = roleIds,
					Scope = "Tenant"
				}
			),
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
		return result switch {
			IssueTenantInvitationResult.InvalidRoles invalid => TypedProblems.ValidationProblem(
				"One or more roleIds are invalid for this tenant",
				ResponseKeys.NotFound,
				invalid.MissingRoleIds.ToDictionary(
					id => id.ToString(),
					id => new[] { $"{id} is not a valid tenant role id" }
				)
			),
			IssueTenantInvitationResult.TenantNotFound => TypedProblems.BadRequest(
				"Tenant not found",
				ResponseKeys.TenantNotFound
			),
			IssueTenantInvitationResult.HasStaffAccount => TypedProblems.BadRequest(
				"This user already has a Staff account. Staff and Tenant accounts are mutually exclusive.",
				ResponseKeys.UserHasStaffAccount
			),
			IssueTenantInvitationResult.AlreadyMember => TypedProblems.BadRequest(
				"User is already member of tenant",
				ResponseKeys.UserAlreadyMemberOfTenant
			),
			IssueTenantInvitationResult.PendingExists => TypedProblems.BadRequest(
				"Pending invitation exists for this tenant",
				ResponseKeys.PendingInvitationExists
			),
			IssueTenantInvitationResult.TooManyRoles tooMany => TypedProblems.ValidationProblem(
				tooMany.Reason,
				tooMany.TranslationKey,
				new Dictionary<string, string[]> { ["roleIds"] = [tooMany.Reason] }
			),
			_ => throw new InvalidOperationException(
				"Tenant invitation issuance returned an unsupported result"
			),
		};
	}
}
