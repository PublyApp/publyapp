using System.Text.RegularExpressions;

using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Users.Handlers;

/// <summary>
/// Shared query-filter parsing and validator allowlists for every endpoint that
/// filters users by search, status or access level — the organisation members
/// list (<c>FindTenantUsersAsStaff</c>, also served to the organisation itself),
/// the export (<c>ExportTenantUsersAsStaff</c>, no access filter) and the staff
/// users list (access level). Keeping this in one place means a new <see cref="TenantUserStatus"/>
/// member is accepted by every consumer instead of silently 422ing on the
/// endpoints whose allowlist wasn't updated.
/// </summary>
public static partial class TenantUserFilterQuery {
	// Source of truth: nameof() - rename-safe, no hardcoded strings to maintain.
	private static readonly string[] _AllowedStatuses = [
		nameof(TenantUserStatus.Active),
		nameof(TenantUserStatus.Suspended),
		nameof(TenantUserStatus.GloballySuspended),
	];

	// Snake-case the PascalCase enum member names once at type init. The wire
	// contract uses snake_case tokens (e.g. "globally_suspended"); collapsing to
	// lowercase via .ToLowerInvariant() would yield "globallysuspended" and
	// break the existing wire format. Both the comparison set and the display
	// string derive from the same conversion so they stay in sync.
	[GeneratedRegex("(?<!^)([A-Z])")]
	private static partial Regex _SnakeCaseBoundaryRegex();

	private static string _ToSnakeCase(string value) {
		return TenantUserFilterQuery._SnakeCaseBoundaryRegex().Replace(value, "_$1").ToLowerInvariant();
	}

	public static readonly HashSet<string> AllowedStatusSet =
		new(TenantUserFilterQuery._AllowedStatuses.Select(TenantUserFilterQuery._ToSnakeCase), StringComparer.OrdinalIgnoreCase);

	public static readonly string AllowedStatusesDisplay =
		string.Join(", ", TenantUserFilterQuery._AllowedStatuses.Select(TenantUserFilterQuery._ToSnakeCase).Order());

	// Access level wire tokens, shared by every list that filters on them.
	public const string AccessFullAccess = "full_access";
	public const string AccessStandard = "standard";
	public const string InvalidAccessMessage = "Invalid access value. Must be comma-separated: full_access,standard";

	public static bool IsValidAccess(string? raw) {
		return string.IsNullOrEmpty(raw)
			|| raw.Split(',', StringSplitOptions.TrimEntries)
				.All(part => part is TenantUserFilterQuery.AccessFullAccess or TenantUserFilterQuery.AccessStandard);
	}

	// true = only full-access members, false = only the others; null = both or none.
	public static bool? ParseFullAccess(string? raw) {
		var parts = (raw ?? string.Empty)
			.Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries)
			.ToHashSet(StringComparer.Ordinal);
		if (parts.Contains(TenantUserFilterQuery.AccessFullAccess) == parts.Contains(TenantUserFilterQuery.AccessStandard)) {
			return null;
		}

		return parts.Contains(TenantUserFilterQuery.AccessFullAccess);
	}

	public static IReadOnlySet<TenantUserStatus>? ParseStatuses(string? status) {
		if (status is null) {
			return null;
		}

		var trimmed = status.Trim();
		if (trimmed.Length == 0) {
			return null;
		}

		var parts = trimmed
			.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
		if (parts.Length == 0) {
			return null;
		}

		var statuses = new HashSet<TenantUserStatus>();
		foreach (var part in parts) {
			TenantUserStatus? parsed = UserAccount.ParseTenantStatus(part);
			if (parsed is { } parsedStatus) {
				statuses.Add(parsedStatus);
			}
		}

		return statuses.Count > 0 ? statuses : null;
	}

}
