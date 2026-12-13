using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

public class FindTenantRolesAsStaffResult : CursorPaginatedResult<TenantRoleItem> { }

public class FindTenantRolesAsStaffQuery : CursorPaginatedQuery {
	[FromQuery(Name = "q")]
	public string? Search { get; set; }

	// The list's "Type" filter (Système / Personnalisé) is about the seeded
	// full-access role, not about the tenant's default invitation role.
	[FromQuery(Name = "is_full_access")]
	public string? IsFullAccess { get; set; }

	public bool? GetIsFullAccess() {
		return QueryPredicates.ParseNullableBoolean(this.IsFullAccess);
	}
}

public class FindTenantRolesAsStaffQueryValidator
	: CursorPaginatedQueryValidator<FindTenantRolesAsStaffQuery> {
	public FindTenantRolesAsStaffQueryValidator() {
		this.RuleFor(x => x.Search).MaximumLength(200);

		this.RuleFor(x => x.IsFullAccess)
			.Must(QueryPredicates.BeValidNullableBoolean)
			.WithMessage("is_full_access must be 'true' or 'false'");
	}
}

public sealed class FindTenantRolesAsStaff {
	public static async Task<
		Results<
			Ok<FindTenantRolesAsStaffResult>,
			AppBadRequestHttpResult
		>
	> Handle(
		[FromRoute] string tenantId,
		[AsParameters] FindTenantRolesAsStaffQuery findTenantRolesAsStaffQuery,
		[FromServices] ITenantRoleQueryAsStaffService tenantRoleService,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(tenantId, out var tenantIdGuid)) {
			return TypedProblems.BadRequest("Invalid tenant ID", ResponseKeys.MalformedId);
		}

		return await FindTenantRolesList.FindAsync(
			tenantIdGuid,
			findTenantRolesAsStaffQuery,
			tenantRoleService,
			cancellationToken
		);
	}
}

/// <summary>
/// Shared list pipeline for the staff and tenant self-service role list
/// endpoints: one cursor/sort/filter translation, one row shape.
/// </summary>
public static class FindTenantRolesList {
	public static async Task<
		Results<
			Ok<FindTenantRolesAsStaffResult>,
			AppBadRequestHttpResult
		>
	> FindAsync(
		Guid tenantId,
		FindTenantRolesAsStaffQuery query,
		ITenantRoleQueryAsStaffService tenantRoleService,
		CancellationToken cancellationToken
	) {
		var cursor = query.GetCursor();
		var cursorGuid = Guid.Empty;

		if (!string.IsNullOrEmpty(cursor)) {
			if (!Guid.TryParse(cursor, out cursorGuid)) {
				return TypedProblems.BadRequest("Invalid cursor", ResponseKeys.BadRequest);
			}
		}

		var args = new FindTenantRolesArgs(
			TenantId: tenantId,
			Cursor: cursorGuid,
			Limit: query.GetLimit(),
			SortId: query.GetSortId(),
			SortOrder: query.GetSortOrder(),
			Search: query.Search.ToTrimmedOrNull(),
			IsFullAccess: query.GetIsFullAccess()
		);

		var serviceResult = await tenantRoleService.FindTenantRolesAsync(
			args,
			cancellationToken: cancellationToken
		);

		if (serviceResult is Services.FindTenantRolesResult.CursorNotFound cursorError) {
			return TypedProblems.BadRequest(
				$"Cursor record not found: {cursorError.Cursor}. The record may have been deleted or the cursor is invalid.",
				ResponseKeys.BadRequest
			);
		}

		if (serviceResult is Services.FindTenantRolesResult.InvalidSortId sortIdError) {
			return TypedProblems.BadRequest(
				$"Invalid sort_id: {sortIdError.SortId}. Allowed values: id, name, created_at",
				ResponseKeys.BadRequest
			);
		}

		if (serviceResult is Services.FindTenantRolesResult.Success success) {
			return TypedResults.Ok(new FindTenantRolesAsStaffResult {
				Data = success.Data.Data,
				NextCursor = success.Data.NextCursor,
			});
		}

		throw new InvalidOperationException("Unhandled result type");
	}
}
