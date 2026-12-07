namespace PublyApp.Api.Lib.Utils;

/// <summary>
/// The one reading of a provider's « try again later » hint: the standard
/// <c>Retry-After</c> header (seconds or an HTTP date). <see cref="FromHeader"/> reads
/// it raw, so a caller can tell "header absent" from "header in the past" before it
/// falls back to another signal; <see cref="Cap"/> is the ONE rule that decides what a
/// usable delay is (positive, at most one hour).
/// </summary>
public static class RetryAfterDelay {
	/// <summary>The cap in seconds, for callers that convert a raw number to a delay.</summary>
	public const double MaxSeconds = 3600;

	private static readonly TimeSpan _Cap = TimeSpan.FromSeconds(RetryAfterDelay.MaxSeconds);

	/// <summary>The header's delay as sent, or null when the header is absent.</summary>
	public static TimeSpan? FromHeader(HttpResponseMessage response) {
		var header = response.Headers.RetryAfter;
		return header?.Delta ?? (header?.Date is { } date ? date - DateTimeOffset.UtcNow : null);
	}

	/// <summary>Null for a missing or non-positive delay, else the delay limited to one hour.</summary>
	public static TimeSpan? Cap(TimeSpan? delay) {
		if (delay is null || delay.Value <= TimeSpan.Zero) {
			return null;
		}

		return delay.Value > RetryAfterDelay._Cap ? RetryAfterDelay._Cap : delay;
	}
}
