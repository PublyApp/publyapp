using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib.Utils;

public sealed class ByteSizeFormatterSpec {
	[Theory]
	[InlineData(0L, "0 B")]
	[InlineData(-5L, "0 B")]
	[InlineData(999L, "999 B")]
	[InlineData(1_000L, "1 KB")]
	[InlineData(1_500L, "1.5 KB")]
	[InlineData(977_000L, "977 KB")]
	[InlineData(999_960L, "1 MB")]
	[InlineData(16_800_000L, "16.8 MB")]
	[InlineData(16_777_216L, "16.8 MB")]
	[InlineData(1_500_000_000L, "1.5 GB")]
	public void ItShouldRoundASizeToTheNearestTenth(long bytes, string expected) {
		ByteSizeFormatter.Format(bytes).Should().Be(expected);
	}

	[Theory]
	[InlineData(999L, "999 B")]
	[InlineData(1_500L, "1.5 KB")]
	[InlineData(2_000_000L, "2 MB")]
	[InlineData(8_388_608L, "8.3 MB")]
	[InlineData(16_777_216L, "16.7 MB")]
	[InlineData(999_960L, "999.9 KB")]
	public void ItShouldFloorALimitToATenthSoItNeverReadsAboveTheRealOne(long bytes, string expected) {
		ByteSizeFormatter.Format(bytes, ByteRounding.Floor).Should().Be(expected);
	}
}
