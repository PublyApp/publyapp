using System.Security.Cryptography;
using System.Text;

namespace PublyApp.Api.Modules.Publishing.Lib;

/// <summary>
/// The deterministic publication idempotency key (Epic A §4.1, Epic D §2): derived
/// from the publication row id alone, so the SAME publication yields the SAME key
/// on every enqueue attempt. It keys job_queue's in-flight dedup (F13) and is the
/// first key a provider sees: a retry after a timeout collides with the
/// already-created record instead of duplicating it. Only a write the provider reports
/// as failed for good moves the provider key on (<see cref="After"/>). SHA-256 truncated to 128 bits: deterministic, collision-safe
/// for UUIDv7 inputs, lowercase hex is safe inside an at-proto record key.
/// </summary>
public static class PublicationIdempotencyKey {
	public static string For(Guid publicationId) {
		return PublicationIdempotencyKey._Hash(publicationId.ToByteArray());
	}

	/// <summary>
	/// The key that follows a spent one. Derived, never random: two workers that learn the same
	/// failure agree on the next key, so the provider still sees one post.
	/// </summary>
	public static string After(string spentKey) {
		return PublicationIdempotencyKey._Hash(Encoding.UTF8.GetBytes(spentKey));
	}

	private static string _Hash(byte[] material) {
		return Convert.ToHexString(SHA256.HashData(material), 0, 16).ToLowerInvariant();
	}
}
