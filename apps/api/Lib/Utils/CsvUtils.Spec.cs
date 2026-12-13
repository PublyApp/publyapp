using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib.Utils;

public sealed class CsvUtilsSpec {
	[Theory]
	[InlineData("plain", "plain")]
	[InlineData("", "")]
	[InlineData("a,b", "\"a,b\"")]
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
	public void ItShouldEscapeCsvCell(string raw, string expected) {
		CsvUtils.EscapeCell(raw).Should().Be(expected);
	}
}
