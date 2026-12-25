using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Modules.Permissions.Services;

namespace PublyApp.Api.Modules.Permissions.Handlers.Staff;

public class FindTenantPermissionsQuery {
	// Keep the wire name lowercase to match repo query-parameter conventions and Kiota output.
	[FromQuery(Name = "language")]
	public string? Language { get; set; }

	public string GetLanguage() {
		if (string.IsNullOrEmpty(this.Language)) {
			return SupportedLanguage.English;
		}

		return QueryLanguage.Parse(this.Language)
			?? throw new ArgumentException($"Invalid language: {this.Language}");
	}
}

public class FindTenantPermissionsQueryValidator : AbstractValidator<FindTenantPermissionsQuery> {
	public FindTenantPermissionsQueryValidator() {
		this.RuleFor(x => x.Language)
			.Must(QueryLanguage.BeSupportedOrAbsent)
			.WithMessage(QueryLanguage.Message);
	}
}

public sealed class FindTenantPermissions {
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
		[AsParameters] FindTenantPermissionsQuery findTenantPermissionsQuery,
		[FromServices] IPermissionAsStaffService permissionAsStaffService,
		CancellationToken cancellationToken
	) {
		var language = findTenantPermissionsQuery.GetLanguage();

		// The staff UI consumes this catalog as backend-owned metadata rather than maintaining
		// a frontend enum copy of tenant permissions.
		var permissions = await permissionAsStaffService.FindTenantPermissionsAsync(
			language,
			cancellationToken: cancellationToken
		);

		return TypedResults.Ok(permissions);
	}
}
