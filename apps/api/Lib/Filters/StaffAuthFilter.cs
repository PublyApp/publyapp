using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Lib.Filters;

/// <summary>
/// Verifies that the authenticated user has a staff account.
/// Requires SessionAuthFilter to run first.
/// Sets AccountStaff in AuthContext after successful verification.
/// </summary>
public class StaffAuthFilter : IEndpointFilter {
	private readonly ILogger<StaffAuthFilter> _Logger;

	public StaffAuthFilter(ILogger<StaffAuthFilter> logger) {
		this._Logger = logger;
	}

	public async ValueTask<object?> InvokeAsync(
		EndpointFilterInvocationContext context,
		EndpointFilterDelegate next
	) {
		var httpContext = context.HttpContext;
		var authContext = httpContext.RequestServices.GetRequiredService<IRequestAuthContext>();
		var accountService = httpContext.RequestServices.GetRequiredService<IAccountService>();

		if (!authContext.IsAuthenticated) {
			if (this._Logger.IsEnabled(LogLevel.Error)) {
				this._Logger.LogError("Request userId or sessionToken is missing: {UserId}", authContext.UserId);
				this._Logger.LogError(
					"{SessionAuthFilter} must be passed before {StaffAuthFilter}",
					nameof(SessionAuthFilter),
					nameof(StaffAuthFilter)
				);
			}
			return TypedProblems.InternalServerError("Failed to authenticate user", ResponseKeys.FailedToAuthenticateUser);
		}

		if (authContext.UserId is not Guid userId) {
			throw new InvalidOperationException("User ID is not a valid GUID");
		}

		// An impersonation session is for one tenant: it never gets the staff surface.
		if (!authContext.MayActOnStaffSurface()) {
			this._Logger.LogDebug("Impersonation session refused on the staff surface");
			return TypedProblems.Forbidden("User is not a staff member", ResponseKeys.NotAStaffUser);
		}

		// Verify if the user is a staff member
		var accountStaff = await accountService
			.GetUserStaffAccountAsync(userId, httpContext.RequestAborted);

		if (accountStaff is null) {
			if (this._Logger.IsEnabled(LogLevel.Debug)) {
				this._Logger.LogDebug("User is not a staff member: {UserId}", authContext.UserId);
			}
			return TypedProblems.Forbidden("User is not a staff member", ResponseKeys.NotAStaffUser);
		}

		authContext.AccountStaff = accountStaff;
		return await next(context);
	}
}

/// <summary>
/// Extension methods for applying StaffAuthFilter to route groups and individual routes.
/// </summary>
public static class StaffAuthFilterExtensions {
	/// <summary>
	/// Adds StaffAuthFilter to the route group.
	/// Verifies that the authenticated user has a staff account.
	/// Requires SessionAuthFilter to be applied first.
	/// </summary>
	public static RouteGroupBuilder WithStaffAuthorization(this RouteGroupBuilder builder) {
		return builder
			.AddEndpointFilter<StaffAuthFilter>()
			.ProducesAppProblem(StatusCodes.Status403Forbidden, StatusCodes.Status500InternalServerError);
	}

	/// <summary>
	/// Adds StaffAuthFilter to the route handler.
	/// Verifies that the authenticated user has a staff account.
	/// Requires SessionAuthFilter to be applied first.
	/// </summary>
	public static RouteHandlerBuilder WithStaffAuthorization(this RouteHandlerBuilder builder) {
		return builder
			.AddEndpointFilter<StaffAuthFilter>()
			.Produces<AppProblemDetails>(StatusCodes.Status403Forbidden, "application/problem+json")
			.Produces<AppProblemDetails>(StatusCodes.Status500InternalServerError, "application/problem+json");
	}
}
