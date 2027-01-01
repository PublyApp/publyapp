using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Modules.Permissions.Services;
using PublyApp.Api.Modules.Roles.Services;

namespace PublyApp.Api.Modules.Permissions.Handlers.Staff;

public class FindStaffPermissionsQuery {
	[FromQuery(Name = "language")]
	public string? Language { get; set; }

	public string GetLanguage() {
		return QueryLanguage.ResolveOrEnglish(this.Language);
	}
}

/// <summary>
/// Keeps staff permission localization queries constrained to supported languages at the request
/// boundary. Follows the JsonElementRules.* convention in docs/guides/validator-conventions.md.
/// </summary>
public class FindStaffPermissionsQueryValidator : AbstractValidator<FindStaffPermissionsQuery> {
	public FindStaffPermissionsQueryValidator() {
		this.RuleFor(x => x.Language)
			.Must(QueryLanguage.BeSupportedOrAbsent)
			.WithMessage(QueryLanguage.Message);
	}
}

public sealed class FindStaffPermissions {
	public static async Task<
			Results<
				Ok<
					Dictionary<
						string, // slice key prefix
						Dictionary<string, PermissionAsStaffItem> // permission key -> permission item
					>
				>,
				AppBadRequestHttpResult
			>
	> Handle(
		[AsParameters] FindStaffPermissionsQuery findStaffPermissionsQuery,
		[FromServices] IPermissionAsStaffService permissionAsStaffService,
		[FromServices] IPermissionService permissionService,
		[FromServices] IRequestAuthContext authContext,
		CancellationToken cancellationToken
	) {
		var language = findStaffPermissionsQuery.GetLanguage();

		var permissions = await permissionAsStaffService.FindStaffPermissionsAsync(
			language,
			cancellationToken: cancellationToken
		);

		var held = await permissionService.GetPermissionsAsync(authContext.GetRequiredStaffAccount().UserId);
		foreach (var item in permissions.Values.SelectMany(slice => slice.Values)) {
			item.MayGive = RoleAssignmentQueries.MayGive(held, [item.Key]);
		}

		return TypedResults.Ok(permissions);
	}
}
