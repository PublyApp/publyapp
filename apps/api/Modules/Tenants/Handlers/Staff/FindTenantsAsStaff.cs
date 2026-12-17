using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.Filters;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Permissions.Services;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Tenants.Services;

namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

public class TenantAsStaffItem {
	public Guid Id { get; set; }
	public string Name { get; set; } = string.Empty;
	public string Code { get; set; } = string.Empty;
	public string? DefaultLocale { get; set; }
	public string? LogoUrl { get; set; }
	public int UsersCount { get; set; }
	public int MaxUsers { get; set; }
	public TenantStatus Status { get; set; }
}

public class TenantAsStaffResult {
	public required List<TenantAsStaffItem> Tenants { get; set; }
	public required int Count { get; set; }
}

public class FindTenantsAsStaffQuery : CursorPaginatedQuery {
	[FromQuery(Name = "q")]
	public string? Search { get; set; }

	[FromQuery(Name = "status")]
	public string? Status { get; set; }

	/// <summary>
	/// When set, each row reports whether this user already has a live tenant
	/// membership in it (<c>isLinkedToUser</c>); rows are not filtered.
	/// </summary>
	[FromQuery(Name = "linked_user_id")]
	public Guid? LinkedUserId { get; set; }

	/// <summary>
	/// Archived (soft-deleted) organisations are hidden unless this is true.
	/// They are not filtered out by an index: the partial indexes exclude deleted
	/// rows, which is acceptable at archive volumes (plan #365, phase B).
	/// </summary>
	[FromQuery(Name = "include_deleted")]
	public bool? IncludeDeleted { get; set; }

	/// <summary>
	/// <c>status=archived</c> lists archived organisations (together with the
	/// other asked statuses); <c>include_deleted=true</c> lists them next to
	/// every live row. Otherwise archived organisations stay hidden.
	/// </summary>
	public TenantArchiveScope GetArchiveScope() {
		var asksArchived = (this.Status ?? string.Empty)
			.Split(',', StringSplitOptions.TrimEntries)
			.Any(part => string.Equals(part, FindTenantsAsStaffQuery.ArchivedStatusToken, StringComparison.OrdinalIgnoreCase));
		if (asksArchived) {
			return TenantArchiveScope.Archived;
		}
		return this.IncludeDeleted is true
			? TenantArchiveScope.WithArchived
			: TenantArchiveScope.Live;
	}

	public const string ArchivedStatusToken = "archived";

	public IReadOnlySet<TenantStatus>? GetStatusesOrNull() {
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

		var statuses = new HashSet<TenantStatus>();
		foreach (var part in parts) {
			TenantStatus? parsed = Tenant.ParseStatus(part);
			if (parsed is { } status) {
				statuses.Add(status);
			}
		}
		return statuses.Count > 0 ? statuses : null;
	}
}

public class FindTenantsAsStaffQueryValidator
	: CursorPaginatedQueryValidator<FindTenantsAsStaffQuery> {

	// Source of truth: nameof() - rename-safe, no hardcoded strings to maintain.
	private static readonly string[] _AllowedStatuses = [
		nameof(TenantStatus.Pending),
		nameof(TenantStatus.Active),
		nameof(TenantStatus.Suspended),
		FindTenantsAsStaffQuery.ArchivedStatusToken,
	];

	private static readonly HashSet<string> _AllowedStatusSet =
		new(FindTenantsAsStaffQueryValidator._AllowedStatuses, StringComparer.OrdinalIgnoreCase);

	// Lowercased once at type init so the validation message matches the wire
	// contract (lowercase tokens). Comparison itself stays case-insensitive via
	// OrdinalIgnoreCase - ToLowerInvariant never runs on the request path.
	private static readonly string _AllowedStatusesDisplay =
		string.Join(", ", FindTenantsAsStaffQueryValidator._AllowedStatuses.Select(s => s.ToLowerInvariant()).Order());

	public FindTenantsAsStaffQueryValidator() {
		this.RuleFor(x => x.Search)
			.MaximumLength(200)
			.WithMessage("q must be at most 200 characters");

		this.RuleFor(x => x.Status)
			.Must(raw => {
				if (string.IsNullOrEmpty(raw)) {
					return true;
				}

				// Split WITHOUT RemoveEmptyEntries so empty tokens are caught
				// (",", ",,", "a,,b") instead of being silently dropped.
				var parts = raw.Split(',', StringSplitOptions.TrimEntries);
				if (parts.Length == 0) {
					return false;
				}
				return parts.All(p => p.Length > 0 && FindTenantsAsStaffQueryValidator._AllowedStatusSet.Contains(p));
			})
			.WithMessage($"status must be one of: {FindTenantsAsStaffQueryValidator._AllowedStatusesDisplay}");
	}
}

public class TenantLocaleCountItem {
	public string Locale { get; set; } = string.Empty;
	public int Count { get; set; }
}

public class TenantListCountsResponse {
	public int Total { get; set; }
	public int Active { get; set; }
	public int Pending { get; set; }
	public int Suspended { get; set; }
	public int Members { get; set; }
	public int Seats { get; set; }
	public int Projects { get; set; }
	public int AlmostFull { get; set; }
	public int Full { get; set; }
	public int ActiveThisWeek { get; set; }
	public int PendingInvitations { get; set; }
	public int PendingInvitationTenants { get; set; }
	public int ExpiringInvitations { get; set; }
	public List<TenantLocaleCountItem> ByLocale { get; set; } = [];
}

public class TenantStatusPanelCountsResponse {
	public int Active { get; set; }
	public int Pending { get; set; }
	public int Suspended { get; set; }
	public int Archived { get; set; }
}

public class TenantSeatsPanelCountsResponse {
	public int Full { get; set; }
	public int High { get; set; }
	public int Available { get; set; }
}

/// <summary>
/// Side-panel counters: per status, seats bucket and language. They ignore the
/// status filter but respect the search.
/// </summary>
public class TenantPanelCountsResponse {
	public TenantStatusPanelCountsResponse Status { get; set; } = new();
	public TenantSeatsPanelCountsResponse Seats { get; set; } = new();
	public List<TenantLocaleCountItem> Locales { get; set; } = [];
}

public class FindTenantsAsStaffResponse : CursorPaginatedResult<TenantAsStaffListItem> {
	public int TotalCount { get; set; }
	public TenantListCountsResponse Counts { get; set; } = new();
	public TenantPanelCountsResponse PanelCounts { get; set; } = new();
}

public sealed class FindTenantsAsStaff {
	private static async Task<bool> _CanReadUserMembershipsAsync(
		IRequestAuthContext authContext,
		IPermissionService permissionService
	) {
		if (authContext.AccountStaff is not { } staff) {
			return false;
		}

		var permissions = await permissionService.GetPermissionsAsync(staff.UserId);
		return PermissionLogic.IsGranted(
			permissions,
			PermissionLogic.AllOf(AppPermissions.Staff.Users.GET_FOR_TENANT)
		);
	}

	public static async Task<Results<Ok<FindTenantsAsStaffResponse>, AppBadRequestHttpResult, AppForbiddenHttpResult>>
	Handle(
		[AsParameters] FindTenantsAsStaffQuery findTenantsAsStaffQuery,
		[FromServices] ITenantAsStaffService tenantAsStaffService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IPermissionService permissionService,
		CancellationToken cancellationToken
	) {
		// The membership flag exposes another user's organisations: the same
		// permission as the users endpoints, not just Tenants.LIST. A denied
		// request is refused, never silently stripped of the parameter.
		if (
			findTenantsAsStaffQuery.LinkedUserId is not null
			&& !await FindTenantsAsStaff._CanReadUserMembershipsAsync(
				authContext,
				permissionService
			)
		) {
			return TypedProblems.Forbidden(
				"User does not have the necessary permissions",
				ResponseKeys.UserDoesNotHaveTheNecessaryPermissions
			);
		}

		// Parse cursor - Guid.Empty means first page
		var cursorStr = findTenantsAsStaffQuery.GetCursor();
		var cursorGuid = Guid.Empty;

		if (!string.IsNullOrEmpty(cursorStr)) {
			if (!Guid.TryParse(cursorStr, out cursorGuid)) {
				return TypedProblems.BadRequest("Invalid cursor format", ResponseKeys.BadRequest);
			}
		}

		var limit = findTenantsAsStaffQuery.GetLimit();
		var sortId = findTenantsAsStaffQuery.GetSortId();
		var sortOrder = findTenantsAsStaffQuery.GetSortOrder();

		var args = new FindTenantsAsStaffArgs(
			Cursor: cursorGuid,
			Limit: limit,
			SortId: sortId,
			SortOrder: sortOrder,
			Filters: new FindTenantsAsStaffFilters(
				Search: findTenantsAsStaffQuery.Search.ToTrimmedOrNull(),
				Status: findTenantsAsStaffQuery.GetStatusesOrNull(),
				LinkedUserId: findTenantsAsStaffQuery.LinkedUserId,
				ArchiveScope: findTenantsAsStaffQuery.GetArchiveScope()
			)
		);

		var serviceResult = await tenantAsStaffService.FindTenantsAsStaffAsync(
			args: args,
			cancellationToken: cancellationToken
		);

		// Pattern matching for discriminated union
		if (serviceResult is FindTenantsAsStaffServiceResult.CursorNotFound cursorError) {
			return TypedProblems.BadRequest(
				$"Cursor record not found: {cursorError.Cursor}",
				ResponseKeys.BadRequest
			);
		}

		if (serviceResult is FindTenantsAsStaffServiceResult.InvalidSortId sortIdError) {
			return TypedProblems.BadRequest(
				$"Invalid sort_id: {sortIdError.SortId}. Allowed: created_at, updated_at, name, status",
				ResponseKeys.BadRequest
			);
		}

		if (serviceResult is FindTenantsAsStaffServiceResult.Success success) {
			return TypedResults.Ok(new FindTenantsAsStaffResponse {
				Data = success.Data.Data,
				NextCursor = success.Data.NextCursor,
				TotalCount = success.Counts.Total,
				PanelCounts = new TenantPanelCountsResponse {
					Status = new TenantStatusPanelCountsResponse {
						Active = success.PanelCounts.Status.Active,
						Pending = success.PanelCounts.Status.Pending,
						Suspended = success.PanelCounts.Status.Suspended,
						Archived = success.PanelCounts.Status.Archived,
					},
					Seats = new TenantSeatsPanelCountsResponse {
						Full = success.PanelCounts.Seats.Full,
						High = success.PanelCounts.Seats.High,
						Available = success.PanelCounts.Seats.Available,
					},
					Locales = success.PanelCounts.Locales
						.Select(count => new TenantLocaleCountItem {
							Locale = count.Locale,
							Count = count.Count,
						})
						.ToList(),
				},
				Counts = new TenantListCountsResponse {
					Total = success.Counts.Total,
					Active = success.Counts.Active,
					Pending = success.Counts.Pending,
					Suspended = success.Counts.Suspended,
					Members = success.Counts.Members,
					Seats = success.Counts.Seats,
					Projects = success.Counts.Projects,
					AlmostFull = success.Counts.AlmostFull,
					Full = success.Counts.Full,
					ActiveThisWeek = success.Counts.ActiveThisWeek,
					PendingInvitations = success.Counts.PendingInvitations,
					PendingInvitationTenants = success.Counts.PendingInvitationTenants,
					ExpiringInvitations = success.Counts.ExpiringInvitations,
					ByLocale = success.Counts.ByLocale
						.Select(count => new TenantLocaleCountItem {
							Locale = count.Locale,
							Count = count.Count,
						})
						.ToList(),
				},
			});
		}

		throw new InvalidOperationException("Unhandled result type");
	}
}
