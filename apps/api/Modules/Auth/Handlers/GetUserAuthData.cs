using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Users.Services;

namespace PublyApp.Api.Modules.Auth.Handlers;

public class GetUserAuthDataResult {
	public Guid Id { get; set; }
	public string Email { get; set; } = string.Empty;
	public string? AvatarUrl { get; set; }
	public string? FirstName { get; set; }
	public string? LastName { get; set; }
}

public sealed class GetUserAuthData {
	public static async Task<
	Results<
		Ok<GetUserAuthDataResult>,
		AppUnauthorizedHttpResult
		>
	> Handle(
		IRequestAuthContext authContext,
		ILogger<GetUserAuthData> logger,
		[FromServices] IUserService userService,
		CancellationToken cancellationToken
	) {
		if (!authContext.IsAuthenticated) {
			if (logger.IsEnabled(LogLevel.Error)) {
				logger.LogError("{@GetUserAuthData}", new {
					UserId = authContext.UserId,
					HasSessionToken = authContext.SessionToken is not null
				});
			}
			throw new InvalidOperationException("GetUserAuthData must be set behind SessionAuthFilter.");
		}

		if (authContext.UserId is not Guid userId) {
			throw new InvalidOperationException($"{nameof(authContext.UserId)} is not a GUID");
		}

		var user = await userService.GetUserByIdAsync(userId, cancellationToken);

		if (user is null) {
			if (logger.IsEnabled(LogLevel.Error)) {
				logger.LogError("User not found for session: {@Context}", new {
					UserId = authContext.UserId,
					HasSessionToken = authContext.SessionToken is not null,
				});
			}

			return TypedProblems.Unauthorized("Invalid session", ResponseKeys.InvalidSession);
		}

		var result = new GetUserAuthDataResult {
			Id = user.GetRequiredId(),
			Email = user.Email,
			AvatarUrl = user.AvatarUrl,
			FirstName = user.FirstName,
			LastName = user.LastName
		};

		return TypedResults.Ok(result);
	}
}
