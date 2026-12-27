using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

using PublyApp.Api.Data;
using PublyApp.Api.Lib.Extensions;

namespace PublyApp.Api.Modules.Users.Entities;

public class User : BaseAttributes, INoTenantEntity {
	public string? LastName { get; set; }

	public string? FirstName { get; set; }

	private string _Email = string.Empty;

	[EmailAddress]
	public required string Email {
		get { return this._Email; }
		set { this._Email = value.ToCleanEmailAddress(); }
	}

	public required string Password { get; set; } = string.Empty;

	public string? AvatarUrl { get; set; }

	// Default closed: normal onboarding flows must explicitly activate the identity.
	// This avoids accidentally granting access when a new User is built without a status.
	public UserStatus Status { get; set; } = UserStatus.Suspended;

	public bool IsVerified { get; set; } = false;

	public string? EmailVerifyToken { get; set; }

	public DateTime? EmailVerifyTokenExpiresAt { get; set; }

	public string? PasswordResetToken { get; set; }

	public DateTime? PasswordResetTokenExpiresAt { get; set; }

	// Most recent successful sign-in. Durable on purpose: session rows are deleted
	// on logout and by the expiry cleanup, so they cannot answer « last seen ».
	public DateTime? LastSignInAt { get; set; }

	// Navigation properties
	[JsonIgnore]
	public ICollection<UserAccount> UserAccounts { get; set; } = [];
	[JsonIgnore]
	public ICollection<PublyApp.Api.Modules.Auth.Entities.Session> Sessions { get; set; } = [];

	public static string GetStatusDescription(UserStatus status) {
		return status switch {
			UserStatus.Suspended => nameof(UserStatus.Suspended),
			UserStatus.Active => nameof(UserStatus.Active),
			_ => "Unknown",
		};
	}

	public static UserStatus? ParseStatus(string statusString) {
		var isSuspended = string.Equals(
			statusString,
			nameof(UserStatus.Suspended),
			StringComparison.OrdinalIgnoreCase
		);
		if (isSuspended) {
			return UserStatus.Suspended;
		}
		var isActive = string.Equals(
			statusString,
			nameof(UserStatus.Active),
			StringComparison.OrdinalIgnoreCase
		);
		if (isActive) {
			return UserStatus.Active;
		}
		return null;
	}

	public bool IsSuspended() {
		return User.IsSuspended(this.Status);
	}

	public bool IsActive() {
		return User.IsActive(this.Status);
	}

	public static bool IsSuspended(UserStatus status) {
		return status == UserStatus.Suspended;
	}

	public static bool IsActive(UserStatus status) {
		return status == UserStatus.Active;
	}
}

[JsonConverter(typeof(JsonStringEnumConverter<UserStatus>))]
public enum UserStatus {
	Suspended = 30,
	Active = 40,
}
