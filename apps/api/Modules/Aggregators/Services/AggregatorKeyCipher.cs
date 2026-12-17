using PublyApp.Api.Modules.Aggregators.Entities;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.SocialAccounts.Services;

namespace PublyApp.Api.Modules.Aggregators.Services;

/// <summary>
/// The ONE unprotect-and-check for a stored aggregator key, shared by the tenant CRUD
/// service and the publish path's key-store adapter, with the one user-facing cause.
/// </summary>
public static class AggregatorKeyCipher {
	public const string UnreadableCause = "The stored key can no longer be read. Paste the key again.";

	/// <summary>The plaintext key, or null: a failed decrypt is never a usable key.</summary>
	public static string? TryUnprotect(
		ICredentialProtector protector,
		AggregatorConnection connection,
		AggregatorKind kind
	) {
		var key = protector.Unprotect(
			connection.ProtectedApiKey, AggregatorConnectionService.PurposeFor(kind)
		);
		return key.Outcome == UnprotectOutcome.Ok ? key.Plaintext : null;
	}
}
