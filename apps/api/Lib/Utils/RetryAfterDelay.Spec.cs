using System.Net;
using System.Net.Http.Headers;

using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib.Utils;

public sealed class RetryAfterDelaySpec {
	private static HttpResponseMessage _With(RetryConditionHeaderValue? header) {
		var response = new HttpResponseMessage(HttpStatusCode.TooManyRequests);
		response.Headers.RetryAfter = header;
		return response;
	}

	[Fact]
	public void ItShouldReadSecondsAndCapAtOneHour() {
		RetryAfterDelay.FromHeader(RetryAfterDelaySpec._With(new RetryConditionHeaderValue(TimeSpan.FromSeconds(30))))
			.Should().Be(TimeSpan.FromSeconds(30));
		var fiveHours = RetryAfterDelay.FromHeader(
			RetryAfterDelaySpec._With(new RetryConditionHeaderValue(TimeSpan.FromHours(5)))
		);
		RetryAfterDelay.Cap(fiveHours).Should().Be(TimeSpan.FromHours(1));
	}

	[Fact]
	public void ItShouldReadAnHttpDate() {
		var at = DateTimeOffset.UtcNow.AddMinutes(10);

		var delay = RetryAfterDelay.FromHeader(RetryAfterDelaySpec._With(new RetryConditionHeaderValue(at)));

		delay.Should().BeCloseTo(TimeSpan.FromMinutes(10), TimeSpan.FromSeconds(5));
	}

	[Fact]
	public void ItShouldKeepAnHttpDateInThePastRawSoACallerCanTellItIsNotUsable() {
		// Raw, not filtered: a caller with a second hint must see "the header WAS there"
		// and still get no delay once Cap runs (Mastodon's reset fallback, #2343).
		var past = DateTimeOffset.UtcNow.AddMinutes(-5);

		var delay = RetryAfterDelay.FromHeader(RetryAfterDelaySpec._With(new RetryConditionHeaderValue(past)));

		delay.Should().BeNegative();
		RetryAfterDelay.Cap(delay).Should().BeNull();
	}

	[Fact]
	public void ItShouldAnswerNullWhenAbsentOrNotPositive() {
		RetryAfterDelay.FromHeader(RetryAfterDelaySpec._With(null)).Should().BeNull();
		RetryAfterDelay.Cap(TimeSpan.Zero).Should().BeNull();
		RetryAfterDelay.Cap(null).Should().BeNull();
	}
}
