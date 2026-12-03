using FluentAssertions;

using PublyApp.Api.Modules.Aggregators.Ports;

using Xunit;

namespace PublyApp.Api.Modules.Aggregators.Adapters.Zernio;

// A 2xx body that is not the documented account list must surface as a provider
// failure: an empty import list would hide it.
public sealed class ZernioAggregatorAdapterSpec {
	[Theory]
	[InlineData("[]")]
	[InlineData("\"ok\"")]
	[InlineData("{}")]
	[InlineData("{\"accounts\":{}}")]
	[InlineData("{\"accounts\":[1]}")]
	[InlineData("{\"accounts\":[{\"platform\":\"facebook\"}]}")]
	[InlineData("<html>not json</html>")]
	public void ItShouldReportAMalformedAnswerInsteadOfAnEmptyList(string body) {
		var result = ZernioAggregatorAdapter.ParseAccounts(body);

		result.Should().BeOfType<ListedAccounts.Malformed>()
			.Which.Cause.Should().Contain("unexpected answer");
	}

	[Fact]
	public void ItShouldAcceptAnEmptyAccountArrayAsAnEmptyList() {
		var result = ZernioAggregatorAdapter.ParseAccounts("""{"accounts":[]}""");

		result.Should().BeOfType<ListedAccounts.Success>()
			.Which.Accounts.Should().BeEmpty();
	}

	[Fact]
	public void ItShouldParseTheRowIdentityAndItsHandleFallbacks() {
		var result = ZernioAggregatorAdapter.ParseAccounts(
			"""
			{"accounts":[
			  {"_id":"z1","platform":"Facebook","displayName":"Acme","avatar":"https://cdn.example/a.png"},
			  {"_id":"z2","platform":"instagram","username":"acme","avatarUrl":"https://cdn.example/b.png"}
			]}
			"""
		);

		result.Should().BeOfType<ListedAccounts.Success>()
			.Which.Accounts.Should().Equal(
				new ListedAccount("z1", "facebook", "Acme", "https://cdn.example/a.png"),
				new ListedAccount("z2", "instagram", "acme", "https://cdn.example/b.png")
			);
	}
}
