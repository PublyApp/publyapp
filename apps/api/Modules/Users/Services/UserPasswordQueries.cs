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
		var now = DateTime.UtcNow;
		var updated = await source
			.Where(u => u.Id == userId && u.Password == oldHash)
			.ExecuteUpdateAsync(
				// ExecuteUpdate bypasses the audit hook, so stamp updated_at here.
				setters => setters
					.SetProperty(u => u.Password, newHash)
					.SetProperty(u => u.UpdatedAt, now),
				cancellationToken
			);
		return updated > 0;
	}

	/// <summary>
	/// Single-statement consume of a password-reset token: sets the new hash and
	/// clears the token only while the token is still the stored one and unexpired,
	/// so of two concurrent submissions of the same token exactly one updates a row.
	/// </summary>
	public static async Task<bool> ConsumeResetTokenAndSetPasswordAsync(
		this IQueryable<User> source,
		Guid userId,
		string token,
		string newHash,
		CancellationToken cancellationToken = default
	) {
		var now = DateTime.UtcNow;
		var updated = await source
			.Where(u => u.Id == userId
				&& u.PasswordResetToken == token
				&& (u.PasswordResetTokenExpiresAt == null || u.PasswordResetTokenExpiresAt >= now))
			.ExecuteUpdateAsync(
				setters => setters
					.SetProperty(u => u.Password, newHash)
					.SetProperty(u => u.PasswordResetToken, (string?)null)
					.SetProperty(u => u.PasswordResetTokenExpiresAt, (DateTime?)null)
					.SetProperty(u => u.UpdatedAt, now),
				cancellationToken
			);
		return updated > 0;
	}

	/// <summary>
	/// The sign-in's single guarded write: stamps <c>LastSignInAt</c> (and swaps in the
	/// re-hashed password when <paramref name="upgradedHash"/> is given) only while the
	/// stored hash still equals the one the caller verified. The row lock it takes is held
	/// until the surrounding transaction ends, so it serialises with a concurrent reset or
	/// own-password change. Returns whether a row was updated.
	/// </summary>
	public static async Task<bool> MarkSignedInIfPasswordUnchangedAsync(
		this IQueryable<User> source,
		Guid userId,
		string verifiedHash,
		string? upgradedHash,
		DateTime signedInAt,
		CancellationToken cancellationToken = default
	) {
		var updated = await source
			.Where(u => u.Id == userId && u.Password == verifiedHash)
			.ExecuteUpdateAsync(
				setters => {
					_ = setters.SetProperty(u => u.LastSignInAt, signedInAt);
					if (upgradedHash is not null) {
						// ExecuteUpdate bypasses the audit hook, so stamp updated_at here.
						_ = setters
							.SetProperty(u => u.Password, upgradedHash)
							.SetProperty(u => u.UpdatedAt, signedInAt);
					}
				},
				cancellationToken
			);
		return updated > 0;
	}
}
