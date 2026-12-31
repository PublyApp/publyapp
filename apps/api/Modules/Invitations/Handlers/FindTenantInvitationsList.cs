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

namespace PublyApp.Api.Modules.Invitations.Handlers;

public class FindInvitationsForTenantAsStaffResult : CursorPaginatedResult<StaffTenantInvitationListItem> {
}

public class FindInvitationsForTenantAsStaffQuery : CursorPaginatedQuery {
	[FromQuery(Name = "q")]
	public string? Search { get; set; }

	[FromQuery(Name = "status")]
	public string? Status { get; set; }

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

public class FindInvitationsForTenantAsStaffQueryValidator : CursorPaginatedQueryValidator<FindInvitationsForTenantAsStaffQuery> {
	// Source of truth: nameof() — rename-safe, no hardcoded strings to maintain.
	private static readonly string[] _AllowedStatuses = [
		nameof(InvitationEffectiveStatus.Pending),
		nameof(InvitationEffectiveStatus.Accepted),
		nameof(InvitationEffectiveStatus.Expired),
		nameof(InvitationEffectiveStatus.Revoked),
	];

	private static readonly HashSet<string> _AllowedStatusSet =
		new(FindInvitationsForTenantAsStaffQueryValidator._AllowedStatuses, StringComparer.OrdinalIgnoreCase);

	// Lowercased once at type init so the validation message matches the wire
	// contract (lowercase tokens). Comparison itself stays case-insensitive via
	// OrdinalIgnoreCase — ToLowerInvariant never runs on the request path.
	private static readonly string _AllowedStatusesDisplay =
		string.Join(", ", FindInvitationsForTenantAsStaffQueryValidator._AllowedStatuses.Select(s => s.ToLowerInvariant()).Order());

	public FindInvitationsForTenantAsStaffQueryValidator() {
		this.RuleFor(x => x.Search).MaximumLength(200);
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
				return parts.All(p => p.Length > 0 && FindInvitationsForTenantAsStaffQueryValidator._AllowedStatusSet.Contains(p));
			})
			.WithMessage($"Status must be one of: {FindInvitationsForTenantAsStaffQueryValidator._AllowedStatusesDisplay}");
	}
}

public sealed class FindInvitationsForTenantAsStaff {
	public static async Task<Results<Ok<FindInvitationsForTenantAsStaffResult>, AppBadRequestHttpResult>> Handle(
		string tenantId,
		[AsParameters] FindInvitationsForTenantAsStaffQuery query,
		[FromServices] IInvitationQueryService invitationQueryService,
		[FromServices] IInvitationViewerRights viewerRights,
		[FromServices] IRequestAuthContext authContext,
		CancellationToken cancellationToken = default
	) {
		if (!Guid.TryParse(tenantId, out var tenantGuid)) {
			return TypedProblems.BadRequest("Invalid tenant ID", ResponseKeys.BadRequest);
		}

		return await FindTenantInvitationsList.FindAsync(
			tenantGuid,
			query,
			invitationQueryService,
			defaultStatuses: null,
			ids => viewerRights.FindAsync(
				RoleAssignmentActor.Staff(authContext.GetRequiredStaffAccount().UserId), ids, cancellationToken
			),
			cancellationToken
		);
	}
}

/// <summary>
/// Shared list pipeline for the staff and tenant self-service invitation
/// endpoints. <c>defaultStatuses</c> applies when the caller
/// sends no <c>status</c> filter.
/// </summary>
public static class FindTenantInvitationsList {
	public static async Task<Results<Ok<FindInvitationsForTenantAsStaffResult>, AppBadRequestHttpResult>> FindAsync(
		Guid tenantGuid,
		FindInvitationsForTenantAsStaffQuery query,
		IInvitationQueryService invitationQueryService,
		IReadOnlySet<InvitationEffectiveStatus>? defaultStatuses,
		Func<IReadOnlyCollection<Guid>, Task<Dictionary<Guid, InvitationActions>>> findActions,
		CancellationToken cancellationToken
	) {
		var cursor = query.GetCursor();
		var cursorGuid = Guid.Empty;

		if (!string.IsNullOrEmpty(cursor)) {
			if (!Guid.TryParse(cursor, out cursorGuid)) {
				return TypedProblems.BadRequest("Invalid cursor", ResponseKeys.BadRequest);
			}
		}

		var limit = query.GetLimit();
		var sortId = query.GetSortId();
		var sortOrder = query.GetSortOrder();

		var args = new FindTenantInvitationsArgs {
			Cursor = cursorGuid,
			Limit = limit,
			SortId = sortId,
			SortOrder = sortOrder,
			Filters = new FindTenantInvitationsFilters {
				Search = query.Search.ToTrimmedOrNull(),
				Status = query.GetStatusesOrNull() ?? defaultStatuses,
			},
		};

		var serviceResult = await invitationQueryService.FindTenantInvitationsAsync(
			tenantId: tenantGuid,
			args: args,
			cancellationToken: cancellationToken
		);

		if (serviceResult is Services.FindTenantInvitationsResult.CursorNotFound cursorError) {
			return TypedProblems.BadRequest(
				$"Cursor record not found: {cursorError.Cursor}. The record may have been deleted or the cursor is invalid.",
				ResponseKeys.BadRequest
			);
		}

		if (serviceResult is Services.FindTenantInvitationsResult.InvalidSortId sortIdError) {
			return TypedProblems.BadRequest(
				$"Invalid sort_id: {sortIdError.SortId}. Allowed values: created_at, expires_at, email, accepted_at",
				ResponseKeys.BadRequest
			);
		}

		if (serviceResult is Services.FindTenantInvitationsResult.Success success) {
			var actions = await findActions(success.Data.Data.Select(item => item.Id).ToList());
			foreach (var item in success.Data.Data) {
				item.CanRevoke = actions[item.Id].CanRevoke;
				item.CanSend = actions[item.Id].CanSend;
			}

			return TypedResults.Ok(new FindInvitationsForTenantAsStaffResult {
				Data = success.Data.Data,
				NextCursor = success.Data.NextCursor,
			});
		}

		throw new InvalidOperationException("Unhandled result type");
	}
}
