using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Invitations.Services;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Invitations.Handlers.Staff;

public class StaffInvitationListCounts {
	public int Total { get; set; }
	public int Pending { get; set; }
	public int Accepted { get; set; }
	public int Expired { get; set; }
	public int Revoked { get; set; }
	public int ExpiringSoon { get; set; }

	// Invitations per profile over the whole filtered collection (not the page).
	public List<StaffRoleCountItem> RoleCounts { get; set; } = [];
}

public class FindStaffInvitationsResult : CursorPaginatedResult<InvitationListItem> {
	public int TotalCount { get; set; }
	public StaffInvitationListCounts Counts { get; set; } = new();
}

public class FindStaffInvitationsQuery : CursorPaginatedQuery {
	[FromQuery(Name = "status")] public string? Status { get; set; }

	[FromQuery(Name = "q")] public string? Search { get; set; }

	// CSV of role ids: invitations holding ANY of them (ids, not names: a role
	// name may itself contain a comma).
	[FromQuery(Name = "role_id")] public string? RoleId { get; set; }

	public IReadOnlySet<Guid>? GetRoleIdsOrNull() {
		if (string.IsNullOrWhiteSpace(this.RoleId)) {
			return null;
		}

		var ids = new HashSet<Guid>();
		foreach (var part in this.RoleId.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)) {
			if (Guid.TryParse(part, out var id)) {
				ids.Add(id);
			}
		}

		return ids.Count > 0 ? ids : null;
	}

	// Returns null (not throws) on unparseable tokens because the validator is
	// the single rejection point for malformed input — by the time this runs,
	// the raw string has already passed validation.
	public IReadOnlySet<InvitationEffectiveStatus>? GetStatusesOrNull() {
		if (this.Status is null) {
			return null;
		}

		var trimmed = this.Status.Trim();
		if (trimmed.Length == 0) {
			return null;
		}

		var parts = trimmed
			.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
		if (parts.Length == 0) {
			return null;
		}

		var statuses = new HashSet<InvitationEffectiveStatus>();
		foreach (var part in parts) {
			var parsed = Invitation.ParseEffectiveStatus(part);
			if (parsed is { } status) {
				statuses.Add(status);
			}
		}
		return statuses.Count > 0 ? statuses : null;
	}
}

public class FindStaffInvitationsQueryValidator : CursorPaginatedQueryValidator<FindStaffInvitationsQuery> {
	// Source of truth: nameof() — rename-safe, no hardcoded strings to maintain.
	private static readonly string[] _AllowedStatuses = [
		nameof(InvitationEffectiveStatus.Pending),
		nameof(InvitationEffectiveStatus.Accepted),
		nameof(InvitationEffectiveStatus.Expired),
		nameof(InvitationEffectiveStatus.Revoked),
	];

	private static readonly HashSet<string> _AllowedStatusSet =
		new(FindStaffInvitationsQueryValidator._AllowedStatuses, StringComparer.OrdinalIgnoreCase);

	// Lowercased once at type init so the validation message matches the wire
	// contract (lowercase tokens). Comparison itself stays case-insensitive via
	// OrdinalIgnoreCase — ToLowerInvariant never runs on the request path.
	private static readonly string _AllowedStatusesDisplay =
		string.Join(", ", FindStaffInvitationsQueryValidator._AllowedStatuses.Select(s => s.ToLowerInvariant()).Order());

	public FindStaffInvitationsQueryValidator() {
		this.RuleFor(x => x.Search).MaximumLength(200);
		this.RuleFor(x => x.RoleId)
			.Must(raw => {
				if (string.IsNullOrWhiteSpace(raw)) {
					return true;
				}

				// Empty tokens are rejected, as for status.
				var parts = raw.Split(',', StringSplitOptions.TrimEntries);
				return parts.Length <= 50 && parts.All(part => Guid.TryParse(part, out _));
			})
			.WithMessage("role_id must be a comma-separated list of up to 50 role ids");
		this.RuleFor(x => x.Status)
			.Must(raw => {
				if (string.IsNullOrWhiteSpace(raw)) {
					return true;
				}

				// Split WITHOUT RemoveEmptyEntries so empty tokens are caught
				// (",", ",,", "a,,b") instead of being silently dropped.
				var parts = raw.Split(',', StringSplitOptions.TrimEntries);
				if (parts.Length == 0) {
					return false;
				}
				return parts.All(p => p.Length > 0 && FindStaffInvitationsQueryValidator._AllowedStatusSet.Contains(p));
			})
			.WithMessage($"Status must be one of: {FindStaffInvitationsQueryValidator._AllowedStatusesDisplay}");
	}
}

public sealed class FindStaffInvitations {
	public static async Task<Results<Ok<FindStaffInvitationsResult>, AppBadRequestHttpResult>> Handle(
		[AsParameters] FindStaffInvitationsQuery findStaffInvitationsQuery,
		[FromServices] IInvitationQueryService invitationQueryService,
		[FromServices] IInvitationViewerRights viewerRights,
		[FromServices] IRequestAuthContext authContext,
		CancellationToken cancellationToken = default
	) {
		var cursor = findStaffInvitationsQuery.GetCursor();
		var cursorGuid = Guid.Empty;

		// Cursor must be a Guid; empty means first page.
		if (!string.IsNullOrEmpty(cursor)) {
			if (!Guid.TryParse(cursor, out cursorGuid)) {
				return TypedProblems.BadRequest("Invalid cursor", ResponseKeys.BadRequest);
			}
		}

		var limit = findStaffInvitationsQuery.GetLimit();
		var sortId = findStaffInvitationsQuery.GetSortId();
		var sortOrder = findStaffInvitationsQuery.GetSortOrder();
		var statuses = findStaffInvitationsQuery.GetStatusesOrNull();
		var args = new FindStaffInvitationsArgs {
			Cursor = cursorGuid,
			Limit = limit,
			SortId = sortId,
			SortOrder = sortOrder,
			Statuses = statuses,
			RoleIds = findStaffInvitationsQuery.GetRoleIdsOrNull(),
			Search = findStaffInvitationsQuery.Search.ToTrimmedOrNull(),
		};

		var serviceResult = await invitationQueryService.FindStaffInvitationsAsync(
			args,
			cancellationToken
		);

		if (serviceResult is Services.FindStaffInvitationsResult.CursorNotFound cursorError) {
			return TypedProblems.BadRequest(
				$"Cursor record not found: {cursorError.Cursor}. The record may have been deleted or the cursor is invalid.",
				ResponseKeys.BadRequest
			);
		}

		if (serviceResult is Services.FindStaffInvitationsResult.InvalidSortId sortIdError) {
			// Surface invalid sortId explicitly instead of silently falling back.
			return TypedProblems.BadRequest(
				$"Invalid sort_id: {sortIdError.SortId}. Allowed values: created_at, expires_at, email, accepted_at",
				ResponseKeys.BadRequest
			);
		}

		if (serviceResult is Services.FindStaffInvitationsResult.Success success) {
			var actions = await viewerRights.FindAsync(
				RoleAssignmentActor.Staff(authContext.GetRequiredStaffAccount().UserId),
				success.Data.Data.Select(item => item.Id).ToList(),
				cancellationToken
			);
			foreach (var item in success.Data.Data) {
				item.CanRevoke = actions[item.Id].CanRevoke;
				item.CanSend = actions[item.Id].CanSend;
			}

			return TypedResults.Ok(new FindStaffInvitationsResult {
				Data = success.Data.Data,
				NextCursor = success.Data.NextCursor,
				TotalCount = success.Counts.Total,
				Counts = new StaffInvitationListCounts {
					Total = success.Counts.Total,
					Pending = success.Counts.Pending,
					Accepted = success.Counts.Accepted,
					Expired = success.Counts.Expired,
					Revoked = success.Counts.Revoked,
					ExpiringSoon = success.Counts.ExpiringSoon,
					RoleCounts = success.Counts.RoleCounts
						.Select(StaffRoleCountItem.From)
						.ToList(),
				},
			});
		}

		throw new InvalidOperationException("Unhandled result type");
	}
}
