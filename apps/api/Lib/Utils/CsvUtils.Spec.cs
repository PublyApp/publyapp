using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib.Utils;

public sealed class CsvUtilsSpec {
	[Theory]
	[InlineData("plain", "plain")]
	[InlineData("", "")]
	[InlineData("a,b", "\"a,b\"")]
	[InlineData("a;b", "\"a;b\"")]
	[InlineData("say \"hi\"", "\"say \"\"hi\"\"\"")]
	[InlineData("line\nbreak", "\"line\nbreak\"")]
	[InlineData("line\rbreak", "\"line\rbreak\"")]
	[InlineData("=1+1", "'=1+1")]
	[InlineData("  =1+1", "'  =1+1")]
	[InlineData("\t@SUM(A1:A10)", "'\t@SUM(A1:A10)")]
	[InlineData("+cmd", "'+cmd")]
	[InlineData("-1", "'-1")]
	[InlineData("-1,2", "\"'-1,2\"")]
	[InlineData("a=b", "a=b")]
	[InlineData("  normal", "  normal")]
	public void ItShouldEscapeCsvCellForEitherSeparator(string raw, string expected) {
		CsvUtils.FormatRow(',', raw).Should().Be(expected);
		CsvUtils.FormatRow(';', raw).Should().Be(expected);
	}

	[Fact]
	public void ItShouldJoinCellsWithTheSeparatorAndProtectCellsAfterIt() {
		CsvUtils.FormatRow(';', "a", "=b", "c;d").Should().Be("a;'=b;\"c;d\"");
		CsvUtils.FormatRow(',', "a", "=b", "c;d").Should().Be("a,'=b,\"c;d\"");
	}

	[Theory]
	[InlineData("fr", ';')]
	[InlineData("FR", ';')]
	[InlineData("en", ',')]
	[InlineData("de", ',')]
	[InlineData(null, ',')]
	public void ItShouldPickSemicolonOnlyForFrench(string? language, char expected) {
		CsvUtils.SeparatorFor(language).Should().Be(expected);
	}
}
