using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Invitations.Services;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Invitations.Handlers.Staff;

public record StaffInvitationRole {
	public required Guid Id { get; init; }
	public required string Name { get; init; }
}

public record StaffInvitationDetails {
	public required Guid Id { get; init; }
	public required string Email { get; init; }
	public required InvitationEffectiveStatus Status { get; init; }
	public required DateTime ExpiresAt { get; init; }
	public DateTime? AcceptedAt { get; init; }
	public DateTime? RevokedAt { get; init; }
	public required DateTime CreatedAt { get; init; }
	public required string InvitedByName { get; init; }
	public required Guid InvitedByUserId { get; init; }
	public required List<StaffInvitationRole> Roles { get; init; }
	// Comfort for the screen: what the viewer may do. The action endpoints still judge.
	public bool? CanRevoke { get; set; }
	public bool? CanSend { get; set; }
}

public sealed class GetStaffInvitation {
	public static async Task<Results<
		Ok<StaffInvitationDetails>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult
	>> Handle(
		[FromRoute] string invitationId,
		[FromServices] IInvitationQueryService invitationQueryService,
		[FromServices] IInvitationViewerRights viewerRights,
		[FromServices] IRequestAuthContext authContext,
		CancellationToken cancellationToken = default
	) {
		if (!Guid.TryParse(
			invitationId,
			out var invitationIdGuid
		)) {
			return TypedProblems.BadRequest(
				"Invalid invitation ID",
				ResponseKeys.MalformedId
			);
		}

		var result = await invitationQueryService
			.GetStaffInvitationDetailsAsync(
				invitationIdGuid,
				cancellationToken
			);

		if (result is null) {
			return TypedProblems.NotFound("Invitation not found", ResponseKeys.NotFound);
		}

		var actions = (await viewerRights.FindAsync(
			RoleAssignmentActor.Staff(authContext.GetRequiredStaffAccount().UserId),
			[result.Id],
			cancellationToken
		))[result.Id];

		return TypedResults.Ok(new StaffInvitationDetails {
			CanRevoke = actions.CanRevoke,
			CanSend = actions.CanSend,
			Id = result.Id,
			Email = result.Email,
			Status = result.Status,
			ExpiresAt = result.ExpiresAt,
			AcceptedAt = result.AcceptedAt,
			RevokedAt = result.RevokedAt,
			CreatedAt = result.CreatedAt,
			InvitedByName = result.InvitedByName,
			InvitedByUserId = result.InvitedByUserId,
			Roles = result.Roles.Select(p => new StaffInvitationRole {
				Id = p.Id,
				Name = p.Name
			}).ToList()
		});
	}
}
