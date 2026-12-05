using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Users.Services;

/// <summary>Resolves the post-update no-rows race of the user lifecycle services.</summary>
internal static class UserLifecycleStateResolver {
	internal static async Task<TResult> ResolveAfterNoRowsAsync<TResult>(
		Func<CancellationToken, Task<User?>> loadUser,
		bool expectsSuspended,
		Func<TResult> notFound,
		Func<TResult> alreadyInTargetState,
		string unexpectedMessage,
		CancellationToken cancellationToken
	) {
		var user = await loadUser(cancellationToken);
		if (user is null) {
			return notFound();
		}

		if (user.IsSuspended() == expectsSuspended) {
			return alreadyInTargetState();
		}

		throw new InvalidOperationException(unexpectedMessage);
	}
}
