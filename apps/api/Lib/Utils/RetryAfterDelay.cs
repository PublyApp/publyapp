namespace PublyApp.Api.Lib.Utils;

/// <summary>
/// The one reading of a provider's « try again later » hint: the standard
/// <c>Retry-After</c> header (seconds or an HTTP date), capped at one hour.
/// </summary>
public static class RetryAfterDelay {
	private static readonly TimeSpan _Cap = TimeSpan.FromHours(1);

	/// <summary>The header's delay, or null when it is absent or unusable.</summary>
	public static TimeSpan? FromHeader(HttpResponseMessage response) {
		var header = response.Headers.RetryAfter;
		return RetryAfterDelay.Cap(header?.Delta ?? (header?.Date is { } date ? date - DateTimeOffset.UtcNow : null));
	}

	/// <summary>Null for a missing or non-positive delay, else the delay limited to one hour.</summary>
	public static TimeSpan? Cap(TimeSpan? delay) {
		if (delay is null || delay.Value <= TimeSpan.Zero) {
			return null;
		}

		return delay.Value > RetryAfterDelay._Cap ? RetryAfterDelay._Cap : delay;
	}
}
