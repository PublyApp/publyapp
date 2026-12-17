using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Modules.Users.Services;

public static class UserPasswordQueries {
	/// <summary>
	/// Compare-and-swap on the stored hash: replaces it only while it still equals
	/// <paramref name="oldHash"/>, so a concurrent reset or change is never
	/// overwritten. Returns whether a row was updated.
	/// </summary>
	public static async Task<bool> ReplacePasswordHashIfUnchangedAsync(
		this IQueryable<User> source,
		Guid userId,
		string oldHash,
		string newHash,
		CancellationToken cancellationToken = default
	) {
		var updated = await source
			.Where(u => u.Id == userId && u.Password == oldHash)
			.ExecuteUpdateAsync(
				setters => setters.SetProperty(u => u.Password, newHash),
				cancellationToken
			);
		return updated > 0;
	}
}
