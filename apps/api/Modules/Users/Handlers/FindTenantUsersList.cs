using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Entities;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Users.Handlers;

public class TenantUserItem {
	public Guid Id { get; set; }
	// The tenant membership (UserAccount) id — distinct from Id (the global User id) above.
	// Callers that need to address tenant-scoped membership operations (e.g. tenant-role
	// assign/unassign, which key by user_account_id) MUST use this field, never Id.
	public Guid UserAccountId { get; set; }
	public string Email { get; set; } = string.Empty;
	public string? LastName { get; set; }
	public string? FirstName { get; set; }
	public string? AvatarUrl { get; set; }
	public TenantUserStatus Status { get; set; }
	public bool IsFullAccess { get; set; }
	// The viewer's answer (comfort; the endpoints judge): may act on this member. Null = not asked.
	public bool? CanBeChanged { get; set; }
	// False for a person the staff routes edit (a live staff account): the edit endpoint always
	// answers « not found » for them. Null = not asked.
	public bool? CanBeEdited { get; set; }
	public List<string> Roles { get; set; } = [];
	// The same roles, same order, with their ids and kind.
	public List<TenantUserRoleData> RoleItems { get; set; } = [];
}

public class FindTenantUsersAsStaffResult
	: CursorPaginatedResult<TenantUserItem> { }

public class FindTenantUsersAsStaffQuery
	: CursorPaginatedQuery {
	[FromQuery(Name = "q")]
	public string? Search { get; set; }

	[FromQuery(Name = "status")]
	public string? Status { get; set; }

	// Access level: « full_access » and/or « standard » (CSV). Both or none = all.
	[FromQuery(Name = "access")]
	public string? Access { get; set; }

	public IReadOnlySet<TenantUserStatus>? GetStatusesOrNull() {
		return TenantUserFilterQuery.ParseStatuses(this.Status);
	}

	public bool? GetFullAccessOrNull() {
		return TenantUserFilterQuery.ParseFullAccess(this.Access);
	}
}

public class FindTenantUsersAsStaffQueryValidator
	: CursorPaginatedQueryValidator<
		FindTenantUsersAsStaffQuery
	> {
	public FindTenantUsersAsStaffQueryValidator() {
		this.RuleFor(x => x.Search)
			.MaximumLength(200)
			.WithMessage("q must be at most 200 characters");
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
				return parts.All(p => p.Length > 0 && TenantUserFilterQuery.AllowedStatusSet.Contains(p));
			})
			.WithMessage($"status must be one of: {TenantUserFilterQuery.AllowedStatusesDisplay}");
		this.RuleFor(x => x.Access)
			.Must(TenantUserFilterQuery.IsValidAccess)
			.WithMessage(TenantUserFilterQuery.InvalidAccessMessage);
	}
}

public sealed class FindTenantUsersAsStaff {
	public static async Task<
		Results<
			Ok<FindTenantUsersAsStaffResult>,
			AppBadRequestHttpResult
		>
	> Handle(
		[FromRoute] string tenantId,
		[AsParameters]
			FindTenantUsersAsStaffQuery query,
		[FromServices] ITenantUserQueryService userService,
		[FromServices] ITenantMemberViewerRights viewerRights,
		[FromServices] IRequestAuthContext authContext,
		CancellationToken cancellationToken
	) {
		if (
			!Guid.TryParse(
				tenantId,
				out var tenantIdGuid
			)
		) {
			return TypedProblems.BadRequest(
				"Invalid tenantId",
				ResponseKeys.MalformedId
			);
		}

		return await FindTenantUsersList.FindAsync(
			tenantIdGuid,
			query,
			userService,
			RoleAssignmentActor.Staff(authContext.GetRequiredStaffAccount().UserId),
			viewerRights,
			withCanBeEdited: true,
			cancellationToken
		);
	}
}

/// <summary>
/// Shared list pipeline for the staff and tenant self-service roster
/// endpoints: one cursor/sort/filter translation, one row mapping.
/// </summary>
public static class FindTenantUsersList {
	public static async Task<
		Results<
			Ok<FindTenantUsersAsStaffResult>,
			AppBadRequestHttpResult
		>
	> FindAsync(
		Guid tenantIdGuid,
		FindTenantUsersAsStaffQuery query,
		ITenantUserQueryService userService,
		RoleAssignmentActor actor,
		ITenantMemberViewerRights viewerRights,
		bool withCanBeEdited,
		CancellationToken cancellationToken
	) {
		var cursor = query.GetCursor();
		var cursorGuid = Guid.Empty;

		if (!string.IsNullOrEmpty(cursor)) {
			if (
				!Guid.TryParse(
					cursor,
					out cursorGuid
				)
			) {
				return TypedProblems.BadRequest(
					"Invalid cursor",
					ResponseKeys.BadRequest
				);
			}
		}

		var limit = query.GetLimit();
		var sortId = query.GetSortId();
		var sortOrder = query.GetSortOrder();
		var args = new FindTenantUsersAsStaffArgs(
			Cursor: cursorGuid,
			Limit: limit,
			SortId: sortId,
			SortOrder: sortOrder,
			Filters: new FindTenantUsersAsStaffFilters(
				Search: query.Search.ToTrimmedOrNull(),
				Status: query.GetStatusesOrNull(),
				FullAccess: query.GetFullAccessOrNull()
			)
		);

		var serviceResult =
			await userService.FindTenantUsersAsync(
				tenantId: tenantIdGuid,
				args: args,
				cancellationToken: cancellationToken
			);

		if (
			serviceResult
				is FindTenantUsersResult
					.CursorNotFound cursorError
		) {
			return TypedProblems.BadRequest(
				$"Cursor record not found: "
					+ $"{cursorError.Cursor}.",
				ResponseKeys.BadRequest
			);
		}

		if (
			serviceResult
				is FindTenantUsersResult
					.InvalidSortId sortIdError
		) {
			return TypedProblems.BadRequest(
				$"Invalid sort_id: "
					+ $"{sortIdError.SortId}.",
				ResponseKeys.BadRequest
			);
		}

		if (
			serviceResult
				is FindTenantUsersResult
					.Success success
		) {
			var items = success.Data.Data
						.Select(
							tu => new TenantUserItem {
								Id = tu.User
									.GetRequiredId(),
								UserAccountId = tu.Account
									.GetRequiredId(),
								Email =
									tu.User.Email,
								LastName =
									tu.User.LastName,
								FirstName =
									tu.User.FirstName,
								AvatarUrl =
									tu.User.AvatarUrl,
								Status = UserAccount.GetTenantStatus(
									tu.User.Status,
									tu.Account.Status
								),
								IsFullAccess = tu.IsFullAccess,
								Roles = tu.Roles,
								RoleItems = tu.RoleItems,
							}
						)
						.ToList();
			await viewerRights.FillAsync(
				actor,
				items,
				item => (tenantIdGuid, item.Id),
				(item, canBeChanged) => item.CanBeChanged = canBeChanged,
				cancellationToken
			);
			// Asked by the staff view only; the other list answers null.
			if (withCanBeEdited) {
				var editedAsStaffOnly = await viewerRights.FindEditedAsStaffOnlyAsync(
					items.Select(item => item.Id).ToList(),
					cancellationToken
				);
				foreach (var item in items) {
					item.CanBeEdited = !editedAsStaffOnly.Contains(item.Id);
				}
			}

			return TypedResults.Ok(
				new FindTenantUsersAsStaffResult {
					Data = items,
					NextCursor = success.Data.NextCursor,
				}
			);
		}

		throw new InvalidOperationException(
			"Unhandled result type"
		);
	}
}
