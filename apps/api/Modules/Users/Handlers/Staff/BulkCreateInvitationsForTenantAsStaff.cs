using System.Text.Json;

using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Bulk;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Invitations.Audit;
using PublyApp.Api.Modules.Invitations.Services;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Tenants.Services;
using PublyApp.Api.Modules.Users.Services;
using PublyApp.Api.Modules.Users.Validation;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

public record BulkCreateInvitationsForTenantAsStaffItem {
	public required string Email { get; init; }
	public JsonElement RoleIds { get; init; }
}

public record BulkCreateTenantInvitationsForTenantAsStaffBody {
	public JsonElement Invitations { get; init; }

	public List<BulkCreateInvitationsForTenantAsStaffItem> GetInvitations() {
		return this._ParseInvitations();
	}

	private List<BulkCreateInvitationsForTenantAsStaffItem> _ParseInvitations() {
		var invitations = new List<BulkCreateInvitationsForTenantAsStaffItem>();

		foreach (var invitationItem in this.Invitations.EnumerateArray()) {
			var emailElement = invitationItem.GetProperty("email");
			var roleIdsElement = invitationItem.TryGetProperty("roleIds", out var roleIdsProperty)
				? roleIdsProperty
				: new JsonElement();

			invitations.Add(new BulkCreateInvitationsForTenantAsStaffItem {
				Email = (emailElement.GetString() ?? string.Empty).ToCleanEmailAddress(),
				RoleIds = roleIdsElement,
			});
		}

		return invitations;
	}
}

public record BulkCreateTenantInvitationsForTenantAsStaffCreated {
	public required int SucceededCount { get; init; }
	public required int FailedCount { get; init; }
	public required List<BulkCreateTenantInvitationsFailedItem> FailedItems { get; init; }
}

public sealed class BulkCreateInvitationsForTenantAsStaffBodyValidator
	: AbstractValidator<BulkCreateTenantInvitationsForTenantAsStaffBody> {
	private readonly TenantInvitationRoleIdsValidator _RoleIdsValidator = new();

	public BulkCreateInvitationsForTenantAsStaffBodyValidator() {
		this.RuleFor(x => x.Invitations)
			.Custom((element, context) => {
				if (element.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null) {
					context.AddFailure("Invitations is required");
					return;
				}

				if (element.ValueKind != JsonValueKind.Array) {
					context.AddFailure("Invitations must be an array");
					return;
				}

				var array = element.EnumerateArray().ToList();
				var maxSize = AppEnvironment.Instance.MAX_BULK_INVITATIONS_SIZE;

				if (array.Count == 0) {
					context.AddFailure("Invitations array cannot be empty");
					return;
				}

				if (array.Count > maxSize) {
					context.AddFailure(
						$"Invitations array cannot contain more than {maxSize} items"
					);
					return;
				}

				for (var i = 0; i < array.Count; i++) {
					this._ValidateInvitation(context, array[i], i);
				}
			});
	}

	private void _ValidateInvitation(
		ValidationContext<BulkCreateTenantInvitationsForTenantAsStaffBody> context,
		JsonElement item,
		int index
	) {
		if (item.ValueKind != JsonValueKind.Object) {
			context.AddFailure(
				$"invitations[{index}]",
				$"Invitation at index {index} must be an object"
			);
			return;
		}

		BulkEmailValidation.ValidateItemEmail(
			context, item, $"invitations[{index}].email",
			"Invalid email format", "Email must be a string",
			BulkEmailValidation.NewOccurrences()
		);

		if (!item.TryGetProperty("roleIds", out var roleIdsElement)) {
			return;
		}

		this._ValidateInvitationRoleIds(context, roleIdsElement, index);
	}

	private void _ValidateInvitationRoleIds(
		ValidationContext<BulkCreateTenantInvitationsForTenantAsStaffBody> context,
		JsonElement roleIdsElement,
		int index
	) {
		var roleIdsValidation = this._RoleIdsValidator.Validate(roleIdsElement);
		foreach (var failure in roleIdsValidation.Errors) {
			context.AddFailure(
				$"invitations[{index}].roleIds",
				failure.ErrorMessage
			);
		}

		if (roleIdsElement.ValueKind != JsonValueKind.Array) {
			return;
		}

		var roleIds = roleIdsElement.EnumerateArray().ToList();
		var seenRoleIds = new HashSet<Guid>();
		for (var j = 0; j < roleIds.Count; j++) {
			var roleIdElement = roleIds[j];
			if (roleIdElement.ValueKind != JsonValueKind.String
				|| !roleIdElement.TryGetGuid(out var roleId)
			) {
				continue;
			}

			if (!seenRoleIds.Add(roleId)) {
				context.AddFailure(
					$"invitations[{index}].roleIds[{j}]",
					"Duplicate roleId is not allowed"
				);
			}
		}
	}
}

internal sealed class BulkTenantInvitationItemContext {
	public BulkTenantInvitationItemContext(
		Guid tenantId,
		Guid actorUserId,
		HashSet<Guid> validRoleIds,
		HashSet<string> existingInvitationEmails,
		HashSet<string> seenEmails
	) {
		this.TenantId = tenantId;
		this.ActorUserId = actorUserId;
		this.ValidRoleIds = validRoleIds;
		this.ExistingInvitationEmails = existingInvitationEmails;
		this.SeenEmails = seenEmails;
	}

	public Guid TenantId { get; }
	public Guid ActorUserId { get; }
	public HashSet<Guid> ValidRoleIds { get; }
	public HashSet<string> ExistingInvitationEmails { get; }
	public HashSet<string> SeenEmails { get; }
}

internal readonly record struct BulkTenantInvitationItemOutcome(
	BulkCreateTenantInvitationsFailedItem? Failure,
	(Guid InvitationId, string Email)? Created
);

public sealed class BulkCreateInvitationsForTenantAsStaff {
	public static async Task<Results<
		Ok<BulkCreateTenantInvitationsForTenantAsStaffCreated>,
		AppBadRequestHttpResult,
		AppForbiddenHttpResult
	>> Handle(
		[FromRoute] string tenantId,
		[FromBody] BulkCreateTenantInvitationsForTenantAsStaffBody body,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IRoleAssignmentGuard roleAssignmentGuard,
		[FromServices] IInvitationService invitationService,
		[FromServices] IAccountService accountService,
		[FromServices] ITenantService tenantService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] ILogger<BulkCreateInvitationsForTenantAsStaff> logger,
		CancellationToken cancellationToken = default
	) {
		if (!Guid.TryParse(tenantId, out var tenantIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid tenantId",
				ResponseKeys.MalformedId
			);
		}

		var account = authContext.GetRequiredStaffAccount();

		var tenant = await tenantService.GetTenantByIdIncludingSuspendedAsync(
			tenantIdGuid,
			cancellationToken
		);
		if (tenant is null) {
			return TypedProblems.BadRequest(
				"Tenant not found",
				ResponseKeys.TenantNotFound
			);
		}

		var invitations = body.GetInvitations();
		if (invitations.Count == 0) {
			return TypedResults.Ok(new BulkCreateTenantInvitationsForTenantAsStaffCreated {
				SucceededCount = 0,
				FailedCount = 0,
				FailedItems = [],
			});
		}

		var failedItems = new List<BulkCreateTenantInvitationsFailedItem>();

		var uniqueEmails = invitations
			.Select(invitation => invitation.Email)
			.Distinct(StringComparer.OrdinalIgnoreCase)
			.ToList();

		var allRoleIds = invitations
			.SelectMany(invitation => invitation.RoleIds.ToGuidArrayOrEmpty())
			.Distinct()
			.ToList();

		var existingInvitationEmails = await invitationService.GetPendingTenantInvitationEmailsAsync(
			uniqueEmails,
			tenantIdGuid,
			cancellationToken
		);
		var actor = authContext.GetRequiredStaffAccount();
		if (!await roleAssignmentGuard.CanAssignRolesAsync(
			RoleAssignmentActor.Staff(actor.UserId),
			allRoleIds,
			cancellationToken
		)) {
			return TypedProblems.Forbidden(
				"Only a full-access staff member can assign the full-access role",
				ResponseKeys.FullAccessRoleAssignmentRefused
			);
		}

		var validRoleIds = allRoleIds.Count > 0
			? await invitationService.ValidateTenantRolesAsync(
				tenantIdGuid,
				allRoleIds,
				cancellationToken
			)
			: [];

		var context = new BulkTenantInvitationItemContext(
			tenantId: tenantIdGuid,
			actorUserId: account.UserId,
			validRoleIds: validRoleIds.ToHashSet(),
			existingInvitationEmails: existingInvitationEmails.ToHashSet(
				StringComparer.OrdinalIgnoreCase
			),
			seenEmails: new HashSet<string>(StringComparer.OrdinalIgnoreCase)
		);
		var succeededInvitations = new List<(Guid InvitationId, string Email)>();
		for (var i = 0; i < invitations.Count; i++) {
			var outcome = await BulkCreateInvitationsForTenantAsStaff._CreateItemAsync(
				context,
				i,
				invitations[i],
				accountService,
				invitationService,
				logger,
				cancellationToken
			);

			if (outcome.Failure is { } failure) {
				failedItems.Add(failure);
			} else if (outcome.Created is { } created) {
				succeededInvitations.Add(created);
			}
		}

		await BulkCreateInvitationsForTenantAsStaff._LogCreatedInvitationsAsync(
			auditLogService,
			logger,
			invitations,
			succeededInvitations,
			account.UserId,
			tenantIdGuid
		);

		return TypedResults.Ok(new BulkCreateTenantInvitationsForTenantAsStaffCreated {
			SucceededCount = succeededInvitations.Count,
			FailedCount = failedItems.Count,
			FailedItems = failedItems,
		});
	}

	private static BulkTenantInvitationItemOutcome _Failed(
		int index,
		string email,
		string message,
		string translationKey,
		int? limit = null
	) {
		return new BulkTenantInvitationItemOutcome(
			new BulkCreateTenantInvitationsFailedItem(index, email, message, translationKey, limit),
			null
		);
	}

	private static async Task<BulkTenantInvitationItemOutcome> _CreateItemAsync(
		BulkTenantInvitationItemContext context,
		int index,
		BulkCreateInvitationsForTenantAsStaffItem item,
		IAccountService accountService,
		IInvitationService invitationService,
		ILogger<BulkCreateInvitationsForTenantAsStaff> logger,
		CancellationToken cancellationToken
	) {
		var email = item.Email;
		var roleIds = item.RoleIds.ToGuidArrayOrEmpty();
		if (!context.SeenEmails.Add(email)) {
			return BulkCreateInvitationsForTenantAsStaff._Failed(
				index,
				email,
				"Duplicate email in request",
				ResponseKeys.BadRequest.Value
			);
		}

		if (roleIds.Distinct().Any(roleId => !context.ValidRoleIds.Contains(roleId))) {
			return BulkCreateInvitationsForTenantAsStaff._Failed(
				index,
				email,
				$"One or more roleIds are invalid for tenant {context.TenantId}",
				ResponseKeys.NotFound.Value
			);
		}

		try {
			var blocked = await BulkCreateInvitationsForTenantAsStaff._FindTargetFailureAsync(
				context,
				index,
				email,
				accountService,
				cancellationToken
			);
			if (blocked is { } blockedOutcome) {
				return blockedOutcome;
			}

			var createResult = await invitationService.CreateTenantInvitationAsync(
				new CreateTenantInvitationArgs(
					Email: email,
					TenantId: context.TenantId,
					RoleIds: roleIds,
					InvitedByUserId: context.ActorUserId
				),
				cancellationToken
			);
			if (createResult
				is CreateTenantInvitationResult.InvalidRoleAssignment invalidAssignment
			) {
				return BulkCreateInvitationsForTenantAsStaff._Failed(
					index,
					email,
					invalidAssignment.Reason,
					invalidAssignment.TranslationKey.Value
				);
			}
			if (createResult is CreateTenantInvitationResult.SeatLimitReached full) {
				return BulkCreateInvitationsForTenantAsStaff._Failed(
					index,
					email,
					TenantSeats.LimitReachedMessage(full.Limit),
					ResponseKeys.TenantSeatLimitReached.Value,
					full.Limit
				);
			}
			if (createResult is CreateTenantInvitationResult.PendingExists) {
				return BulkCreateInvitationsForTenantAsStaff._Failed(
					index,
					email,
					"Pending invitation exists for this tenant",
					ResponseKeys.PendingInvitationExists.Value
				);
			}
			if (createResult is not CreateTenantInvitationResult.Success success) {
				throw new InvalidOperationException(
					"Tenant invitation creation returned an unsupported result"
				);
			}

			return new BulkTenantInvitationItemOutcome(
				null,
				(success.Invitation.GetRequiredId(), email)
			);
		} catch (Exception ex) {
			logger.LogWarning(
				ex,
				"Failed tenant bulk invitation for {Email} at index {Index}",
				email,
				index
			);
			return BulkCreateInvitationsForTenantAsStaff._Failed(
				index,
				email,
				"Unable to create invitation",
				ResponseKeys.InternalServerError.Value
			);
		}
	}

	/// <summary>
	/// Returns the failure when the e-mail cannot be invited (staff account, already a member,
	/// pending invitation), or null when the invitation may be created.
	/// </summary>
	private static async Task<BulkTenantInvitationItemOutcome?> _FindTargetFailureAsync(
		BulkTenantInvitationItemContext context,
		int index,
		string email,
		IAccountService accountService,
		CancellationToken cancellationToken
	) {
		var invitationTarget = await accountService.ResolveTenantInvitationTargetByEmailAsync(
			email,
			context.TenantId,
			cancellationToken
		);

		if (invitationTarget is ResolveTenantInvitationTargetByEmailResult.UserHasStaffAccount) {
			return BulkCreateInvitationsForTenantAsStaff._Failed(
				index,
				email,
				"This user already has a Staff account",
				ResponseKeys.UserHasStaffAccount.Value
			);
		}

		if (invitationTarget
			is ResolveTenantInvitationTargetByEmailResult.UserAlreadyMemberOfTenant
		) {
			return BulkCreateInvitationsForTenantAsStaff._Failed(
				index,
				email,
				"User is already member of tenant",
				ResponseKeys.UserAlreadyMemberOfTenant.Value
			);
		}

		if (invitationTarget is not (ResolveTenantInvitationTargetByEmailResult.UserNotFound
			or ResolveTenantInvitationTargetByEmailResult.EligibleExistingUser)) {
			throw new InvalidOperationException(
				$"Unexpected tenant invitation target: {invitationTarget}"
			);
		}

		if (context.ExistingInvitationEmails.Contains(email)) {
			return BulkCreateInvitationsForTenantAsStaff._Failed(
				index,
				email,
				"Pending invitation exists for this tenant",
				ResponseKeys.PendingInvitationExists.Value
			);
		}

		return null;
	}

	private static async Task _LogCreatedInvitationsAsync(
		IAuditLogService auditLogService,
		ILogger<BulkCreateInvitationsForTenantAsStaff> logger,
		IReadOnlyList<BulkCreateInvitationsForTenantAsStaffItem> invitations,
		IReadOnlyList<(Guid InvitationId, string Email)> succeededInvitations,
		Guid actorUserId,
		Guid tenantId
	) {
		var emailByInvitationId = succeededInvitations
			.ToDictionary(invitation => invitation.InvitationId, invitation => invitation.Email);

		await BulkActionAudits.WriteManyBestEffortAsync(
			auditLogService,
			actorUserId,
			InvitationAuditActions.Invitation.Created,
			succeededInvitations.Select(invitation => invitation.InvitationId).ToList(),
			invitationId => new {
				Email = emailByInvitationId[invitationId],
				TenantId = tenantId,
				RoleIds = invitations
					.First(x => x.Email == emailByInvitationId[invitationId])
					.RoleIds.ToGuidArrayOrEmpty(),
				Scope = "Tenant"
			},
			(log, ex, _, _) => log.LogWarning(
				ex,
				"Failed to write audit log entries for bulk tenant invitation creation"
			),
			logger
		);
	}
}
