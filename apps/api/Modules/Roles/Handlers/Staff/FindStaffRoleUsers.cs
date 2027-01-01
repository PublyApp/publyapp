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

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

public class StaffRoleUserItem {
	public Guid Id { get; set; }
	public string Email { get; set; } = string.Empty;
	public string? LastName { get; set; }
	public string? FirstName { get; set; }
	public string? AvatarUrl { get; set; }
	public UserStatus Status { get; set; }
	// The viewer's answer (comfort; the endpoints judge): may take a role from this person. Null = not asked.
	public bool? CanBeChanged { get; set; }
}

public class FindStaffRoleUsersResult {
	public required List<StaffRoleUserItem> Users { get; set; }
	public required int Count { get; set; }
}

public class FindStaffRoleUsersQuery : OffsetPaginatedQuery {
	[FromQuery(Name = "q")]
	public string? Search { get; set; }

}

public class FindStaffRoleUsersQueryValidator
	: OffsetPaginatedQueryValidator<FindStaffRoleUsersQuery> {
	public FindStaffRoleUsersQueryValidator() {
		this.RuleFor(x => x.Search).MaximumLength(200);
	}
}

public sealed class FindStaffRoleUsers {
	public static async Task<
		Results<
			Ok<FindStaffRoleUsersResult>,
			AppNotFoundHttpResult,
			AppBadRequestHttpResult
		>
	> Handle(
		[FromRoute] string roleId,
		[AsParameters] FindStaffRoleUsersQuery query,
		[FromServices] IStaffRoleUserAssignmentAsStaffService staffRoleUserAssignmentAsStaffService,
		[FromServices] IStaffTargetGuard targetGuard,
		[FromServices] IRequestAuthContext authContext,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(roleId, out var roleIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid roleId",
				ResponseKeys.MalformedId
			);
		}

		// NOTE: This uses offset pagination because the existing Role Users tab UI already
		// uses page/limit table state. We can migrate to cursor later if the UX demands it.
		var page = query.GetPage();
		var limit = query.GetLimit();
		var sortId = query.GetSortId();
		var sortOrder = query.GetSortOrder();

		var args = new FindStaffRoleUsersArgs(
			RoleId: roleIdGuid,
			Page: page,
			Limit: limit,
			SortId: sortId,
			SortOrder: sortOrder,
			Search: query.Search.ToTrimmedOrNull()
		);

		var serviceResult =
			await staffRoleUserAssignmentAsStaffService.FindStaffRoleUsersAsync(
				args: args,
				cancellationToken: cancellationToken
			);

		if (serviceResult is FindStaffRoleUsersServiceResult.RoleNotFound) {
			return TypedProblems.NotFound(
				"Role not found",
				ResponseKeys.NotFound
			);
		}

		if (
			serviceResult is FindStaffRoleUsersServiceResult.InvalidSortId sortIdError
		) {
			return TypedProblems.BadRequest(
				$"Invalid sort_id: {sortIdError.SortId}.",
				ResponseKeys.BadRequest
			);
		}

		if (serviceResult is FindStaffRoleUsersServiceResult.Success success) {
			// Once per page, the same rule as removing a role from a colleague.
			var refusedIds = await targetGuard.FindRefusedAsync(
				authContext.GetRequiredStaffAccount().UserId,
				success.Users.Select(u => u.UserId).ToList(),
				cancellationToken
			);

			return TypedResults.Ok(
				new FindStaffRoleUsersResult {
					Users = success.Users
						.Select(u => new StaffRoleUserItem {
							Id = u.UserId,
							Email = u.Email,
							LastName = u.LastName,
							FirstName = u.FirstName,
							AvatarUrl = u.AvatarUrl,
							Status = u.Status,
							CanBeChanged = !refusedIds.Contains(u.UserId),
						})
						.ToList(),
					Count = success.Count,
				}
			);
		}

		throw new InvalidOperationException("Unhandled result type");
	}
}
