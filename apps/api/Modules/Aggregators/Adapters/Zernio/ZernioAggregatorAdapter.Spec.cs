using System.Text.Json;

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
				new ListedAccount("z1", "facebook", "Acme", "https://cdn.example/a.png", AggregatorAccountHealth.Usable),
				new ListedAccount("z2", "instagram", "acme", "https://cdn.example/b.png", AggregatorAccountHealth.Usable)
			);
	}

	[Fact]
	public void ItShouldReadTheStateFieldsAndTreatAnythingElseAsUsable() {
		var result = ZernioAggregatorAdapter.ParseAccounts(
			"""
			{"accounts":[
			  {"_id":"a","platform":"facebook","username":"a","isActive":true,"needsReconnection":true,"enabled":true},
			  {"_id":"b","platform":"facebook","username":"b","isActive":true,"needsReconnection":false,"enabled":true},
			  {"_id":"c","platform":"facebook","username":"c"},
			  {"_id":"d","platform":"facebook","username":"d","needsReconnection":"yes","enabled":"no"},
			  {"_id":"e","platform":"facebook","username":"e","needsReconnection":null,"enabled":null,"isActive":false},
			  {"_id":"f","platform":"facebook","username":"f","enabled":false},
			  {"_id":"g","platform":"facebook","username":"g","needsReconnection":true,"enabled":false}
			]}
			"""
		);

		result.Should().BeOfType<ListedAccounts.Success>()
			.Which.Accounts.Select(account => account.Health)
			.Should().Equal(
				AggregatorAccountHealth.NeedsReconnection,
				AggregatorAccountHealth.Usable,
				AggregatorAccountHealth.Usable,
				AggregatorAccountHealth.Usable,
				AggregatorAccountHealth.Usable,
				AggregatorAccountHealth.CannotPost,
				AggregatorAccountHealth.NeedsReconnection
			);
	}

	private const string _Published = """
		{"post":{"_id":"p1","status":"published","platforms":[
		  {"platform":"facebook","status":"published","platformPostId":"fb1","platformPostUrl":"https://facebook.example/fb1"}]}}
		""";

	[Theory]
	[InlineData(201)]
	[InlineData(200)]
	[InlineData(207)]
	public void ItShouldReadAPublishedPost(int status) {
		var result = ZernioAggregatorAdapter.ClassifyPost(status, ZernioAggregatorAdapterSpec._Published, null);

		result.Should().Be(new AggregatorPostResult.Published("p1", "fb1", "https://facebook.example/fb1"));
	}

	[Theory]
	[InlineData(401, "{}", AggregatorErrorCategory.KeyRejected)]
	[InlineData(402, "{}", AggregatorErrorCategory.PlanLimit)]
	[InlineData(403, "{\"code\":\"PROFILE_OVER_LIMIT\"}", AggregatorErrorCategory.PlanLimit)]
	[InlineData(403, "{\"code\":\"ACCOUNT_DISCONNECTED\"}", AggregatorErrorCategory.AccountProblem)]
	[InlineData(400, "{}", AggregatorErrorCategory.ContentRejected)]
	[InlineData(409, "{\"existingPostId\":\"p0\"}", AggregatorErrorCategory.DuplicateContent)]
	[InlineData(409, "{\"error\":\"idempotency_conflict\"}", AggregatorErrorCategory.WriteMayHaveLanded)]
	// The error code decides first: a same-key write still in flight is never a content duplicate.
	[InlineData(409, "{\"error\":\"idempotency_conflict\",\"existingPostId\":\"p0\"}", AggregatorErrorCategory.WriteMayHaveLanded)]
	[InlineData(409, "{}", AggregatorErrorCategory.WriteMayHaveLanded)]
	[InlineData(503, "<html>down</html>", AggregatorErrorCategory.WriteMayHaveLanded)]
	[InlineData(429, "{}", AggregatorErrorCategory.Transient)]
	[InlineData(404, "{}", AggregatorErrorCategory.Transient)]
	// The post may have been saved all the same.
	[InlineData(500, "", AggregatorErrorCategory.WriteMayHaveLanded)]
	[InlineData(502, "", AggregatorErrorCategory.WriteMayHaveLanded)]
	[InlineData(408, "", AggregatorErrorCategory.WriteMayHaveLanded)]
	[InlineData(202, "{}", AggregatorErrorCategory.WriteMayHaveLanded)]
	public void ItShouldClassifyAnErrorAnswer(int status, string body, AggregatorErrorCategory expected) {
		var result = ZernioAggregatorAdapter.ClassifyPost(status, body, TimeSpan.FromSeconds(7));

		var failed = result.Should().BeOfType<AggregatorPostResult.Failed>().Subject;
		failed.Category.Should().Be(expected);
		failed.RetryAfter.Should().Be(TimeSpan.FromSeconds(7));
		failed.Cause.Should().StartWith("Zernio");
	}

	[Theory]
	[InlineData("failed", "auth_expired", AggregatorErrorCategory.AccountProblem)]
	[InlineData("failed", "quota_exhausted", AggregatorErrorCategory.Transient)]
	[InlineData("failed", "platform_rate_limit", AggregatorErrorCategory.WriteMayHaveLanded)]
	[InlineData("failed", "user_abuse", AggregatorErrorCategory.WriteMayHaveLanded)]
	[InlineData("failed", "user_content", AggregatorErrorCategory.ContentRejected)]
	// An unrecognised category proves nothing about the post.
	[InlineData("failed", "platform_timeout", AggregatorErrorCategory.WriteMayHaveLanded)]
	[InlineData("cancelled", null, AggregatorErrorCategory.WriteMayHaveLanded)]
	[InlineData("something_new", null, AggregatorErrorCategory.WriteMayHaveLanded)]
	public void ItShouldClassifyAPlatformThatDidNotPublish(string state, string? category, AggregatorErrorCategory expected) {
		var errorCategory = category is null ? "null" : "\"" + category + "\"";
		var body = "{\"post\":{\"_id\":\"p1\",\"platforms\":[{\"status\":\"" + state + "\",\"errorCategory\":" + errorCategory + "}]}}";

		var result = ZernioAggregatorAdapter.ClassifyPost(207, body, null);

		result.Should().BeOfType<AggregatorPostResult.Failed>().Which.Category.Should().Be(expected);
	}

	[Theory]
	[InlineData("auth_expired", "1", null, true)]
	[InlineData("account_issue", "1", null, true)]
	[InlineData("user_content", "1", null, true)]
	[InlineData("platform_rejected", "1", null, true)]
	[InlineData("quota_exhausted", "1", "0", true)]
	// An earlier try may have put the post online.
	[InlineData("auth_expired", "2", null, false)]
	[InlineData("auth_expired", "1", "1", false)]
	[InlineData("auth_expired", "1", "\"1\"", false)]
	[InlineData("auth_expired", null, null, false)]
	[InlineData("auth_expired", "0", null, false)]
	[InlineData("auth_expired", "\"1\"", null, false)]
	// These can come after the platform took the post: the member checks before any new send.
	[InlineData("platform_rate_limit", "1", null, true)]
	[InlineData("user_abuse", "2", null, true)]
	[InlineData("platform_error", null, null, true)]
	public void ItShouldSpendTheKeyAfterASingleRefusalOrWhenTheMemberMustCheck(
		string category, string? attempts, string? retries, bool expected
	) {
		var counts = (attempts is null ? "" : ",\"publishAttempts\":" + attempts)
			+ (retries is null ? "" : ",\"publishRetries\":" + retries);
		var body = "{\"post\":{\"_id\":\"p1\",\"status\":\"failed\",\"platforms\":[{\"status\":\"failed\",\"errorCategory\":\""
			+ category + "\"" + counts + "}]}}";

		var result = ZernioAggregatorAdapter.ClassifyPost(207, body, null);

		result.Should().BeOfType<AggregatorPostResult.Failed>().Which.SpendsKey.Should().Be(expected);
	}

	[Theory]
	[InlineData("pending")]
	[InlineData("processing")]
	[InlineData("uploading")]
	public void ItShouldReportAPostStillBeingProcessedAsPendingNeverAsAResult(string state) {
		var body = "{\"post\":{\"_id\":\"p1\",\"status\":\"publishing\",\"platforms\":[{\"status\":\"" + state + "\"}]}}";

		var result = ZernioAggregatorAdapter.ClassifyPost(201, body, null);

		result.Should().BeOfType<AggregatorPostResult.Pending>().Which.PostId.Should().Be("p1");
	}

	[Fact]
	public void ItShouldNotCallAPendingPostWithoutAnIdentityPending() {
		var result = ZernioAggregatorAdapter.ClassifyPost(
			201, "{\"post\":{\"platforms\":[{\"status\":\"pending\"}]}}", null
		);

		result.Should().BeOfType<AggregatorPostResult.Failed>()
			.Which.Category.Should().Be(AggregatorErrorCategory.WriteMayHaveLanded);
	}

	// Zernio may fold line endings or trailing spaces: the same text is still the same post.
	[Theory]
	[InlineData("line one\nline two", "line one\r\nline two")]
	[InlineData("line one\nline two", "line one\nline two  \n")]
	[InlineData("  padded", "padded")]
	public void ItShouldTreatTextThatDiffersOnlyByLineEndingsOrTrailingSpacesAsAReplayOfTheSamePost(
		string stored, string sent
	) {
		var body = "{\"post\":{\"_id\":\"p1\",\"content\":" + JsonSerializer.Serialize(stored)
			+ ",\"platforms\":[{\"status\":\"published\",\"platformPostId\":\"fb1\"}]}}";

		var result = ZernioAggregatorAdapter.ClassifyPost(200, body, null, sent);

		result.Should().BeOfType<AggregatorPostResult.Published>();
	}

	[Theory]
	[InlineData(200, "edited", AggregatorErrorCategory.ReplayDiffers)]
	[InlineData(200, "original", null)]
	// Only a 200 is a replay: a fresh 201 is never compared.
	[InlineData(201, "edited", null)]
	public void ItShouldNotReportAnEditedPostAsPublishedWhenAKeyReplaysTheOriginal(
		int status, string sent, AggregatorErrorCategory? expected
	) {
		var body = """{"post":{"_id":"p1","content":"original","platforms":[{"status":"published","platformPostId":"fb1"}]}}""";

		var result = ZernioAggregatorAdapter.ClassifyPost(status, body, null, sent);

		if (expected is null) {
			result.Should().BeOfType<AggregatorPostResult.Published>();
		} else {
			result.Should().BeOfType<AggregatorPostResult.Failed>().Which.Category.Should().Be(expected);
		}
	}

	[Fact]
	public void ItShouldNeverCallAnUnreadableSuccessAPublishedPost() {
		var result = ZernioAggregatorAdapter.ClassifyPost(200, "not json", null);

		result.Should().BeOfType<AggregatorPostResult.Failed>()
			.Which.Category.Should().Be(AggregatorErrorCategory.WriteMayHaveLanded);
	}

	[Theory]
	[InlineData("""{"post":{"status":"published","platforms":[{"status":"published","platformPostUrl":"u"}]}}""")]
	[InlineData("""{"post":{"_id":"","platforms":[{"status":"published","platformPostId":""}]}}""")]
	// The aggregator's own id is not a platform record id.
	[InlineData("""{"post":{"_id":"p1","platforms":[{"status":"published"}]}}""")]
	public void ItShouldNeverCallAPublishedPostWithoutAnIdentityAPublishedPost(string body) {
		var result = ZernioAggregatorAdapter.ClassifyPost(201, body, null);

		result.Should().BeOfType<AggregatorPostResult.Failed>()
			.Which.Category.Should().Be(AggregatorErrorCategory.WriteMayHaveLanded);
	}

	[Fact]
	public void ItShouldNeverPrintTheApiKeyFromAPublishCall() {
		var call = new AggregatorPublishCall(
			"sk_0123456789abcdef", Guid.NewGuid(), "z1", "facebook", "hello", "idem"
		);

		call.ToString().Should().Contain("idem").And.NotContain("sk_0123456789abcdef");
	}
}
