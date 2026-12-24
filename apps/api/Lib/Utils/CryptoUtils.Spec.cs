using FluentAssertions;

using Xunit;

namespace PublyApp.Api.Lib.Utils;

public sealed class CryptoUtilsSpec {
	[Theory]
	[InlineData(1)]
	[InlineData(10)]
	[InlineData(32)]
	[InlineData(300)]
	public void ItShouldReturnTheRequestedLengthFromTheAlphabetOnly(int size) {
		var token = CryptoUtils.RandomString(size);

		token.Should().HaveLength(size);
		token.Where(c => !CryptoUtils.Alphabet.Contains(c)).Should().BeEmpty();
	}

	[Fact]
	public void ItShouldKeepTheStoredAlphabet() {
		CryptoUtils.Alphabet.Should().HaveLength(62);
		CryptoUtils.Alphabet.Should().Be(
			string.Concat(Enumerable.Range('A', 26).Concat(Enumerable.Range('a', 26)).Concat(Enumerable.Range('0', 10)).Select(c => (char)c)));
	}

	[Fact]
	public void ItShouldBeAbleToProduceEveryCharacterOfTheAlphabet() {
		var seen = new HashSet<char>(CryptoUtils.RandomString(20000));

		seen.Should().BeEquivalentTo(CryptoUtils.Alphabet);
	}

	[Fact]
	public void ItShouldDrawEveryCharacterWithTheSameFrequency() {
		var draw = CryptoUtils.RandomString(620_000);

		// 10000 expected per character. A-H count 80000 +- 264 when uniform, 96875 with `byte % 62`.
		draw.Count(c => c is <= 'H' and >= 'A').Should().BeLessThan(85_000);
	}

	[Fact]
	public void ItShouldRejectZeroLength() {
		var act = () => CryptoUtils.RandomString(0);

		act.Should().Throw<ArgumentException>();
	}
}
