namespace PublyApp.Api.Modules.Aggregators.Ports;

/// <summary>The decrypted key of a connection, or why it cannot be used.</summary>
public abstract record AggregatorKeyResult {
	public sealed record Found(string Key, Guid ConnectionId, string ProtectedKey) : AggregatorKeyResult {
		// A record's default ToString would print both the key and its protected form.
		public override string ToString() {
			return $"{nameof(Found)} {{ Key = [REDACTED], ProtectedKey = [REDACTED], "
				+ $"ConnectionId = {this.ConnectionId} }}";
		}
	}

	/// <summary><paramref name="Cause"/> never contains the key.</summary>
	public sealed record Unusable(string Cause) : AggregatorKeyResult;
}

/// <summary>
/// The publish path's key seam (#2343): the ONLY reader of a connection's decrypted key
/// and the ONE writer of a publish-time refusal. Deliberately separate from the tenant
/// CRUD service (Save/Test/Remove/List), so a publish job depends on this small surface
/// instead of taking the drawer's actor service through a scope factory. The spec names
/// it <c>AggregatorKeyStore.GetAsync(connectionId)</c>.
/// </summary>
public interface IAggregatorKeyStore {
	/// <summary>The key to send one call with, decrypted for that call only.</summary>
	Task<AggregatorKeyResult> GetAsync(
		AggregatorKind kind,
		Guid? connectionId,
		CancellationToken cancellationToken
	);

	/// <summary>The id of the connection a key read for this kind would use, or null when none is saved.</summary>
	Task<Guid?> CurrentConnectionIdAsync(AggregatorKind kind, CancellationToken cancellationToken);

	/// <summary>
	/// Flags the connection after the aggregator refused its key. Only the key version
	/// the caller actually used is flagged: a rotation that landed in flight stays valid.
	/// </summary>
	Task FlagInvalidAsync(
		AggregatorKind kind,
		Guid? connectionId,
		string? protectedKey,
		string cause,
		CancellationToken cancellationToken
	);
}
