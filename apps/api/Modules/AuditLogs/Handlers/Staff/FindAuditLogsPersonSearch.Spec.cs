using System.Text.Json;

using FluentAssertions;

using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;

using Xunit;

namespace PublyApp.Api.Modules.AuditLogs.Handlers.Staff;

/// <summary>
/// The activity log search matches the actor with the shared people rule (#3108): each word on
/// the actor's first name, last name or e-mail. The action and the IP address still match the
/// whole text, as before, and % and _ are literals.
/// </summary>
public sealed class FindAuditLogsPersonSearchSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public FindAuditLogsPersonSearchSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldFindTheActorByFullNameInEitherOrderAndByEachWord() {
		var s = await this._SeedAsync();

		foreach (var query in new[] {
			$"Nadia Rivière{s.Marker}",
			$"Rivière{s.Marker} Nadia",
			$"  nadia   RIVIÈRE{s.Marker}  ".Replace("RIVIÈRE", $"rivière"),
			$"Nadia",
			$"nadia-{s.Marker}",
			$"Nadia nadia-{s.Marker}",
		}) {
			(await this._SearchAsync(query)).Should().Contain(s.ActorLogId, $"'{query}'");
		}

		(await this._SearchAsync($"Nadia Karim{s.Marker}")).Should().NotContain(s.ActorLogId);
		(await this._SearchAsync($"Rivière{s.Marker}")).Should().Contain([s.ActorLogId, s.OtherLogId]);
	}

	[Fact]
	public async Task ItShouldKeepMatchingTheActionAndTheIpAddressWithTheWholeText() {
		var s = await this._SeedAsync();

		(await this._SearchAsync($"search2.{s.Marker}.done")).Should().Contain(s.OtherLogId);
		(await this._SearchAsync($"10.{s.Marker[..4]}")).Should().BeEmpty("no row has this address");
		(await this._SearchAsync("203.0.113.")).Should().Contain(s.OtherLogId);
	}

	[Fact]
	public async Task ItShouldTreatPercentAndUnderscoreAsLiterals() {
		var s = await this._SeedAsync();

		(await this._SearchAsync($"search2.{s.Marker}%")).Should().BeEmpty();
		(await this._SearchAsync($"search2_{s.Marker}")).Should().BeEmpty();
		(await this._SearchAsync("%")).Should().NotContain(s.ActorLogId).And.NotContain(s.OtherLogId);
	}

	[Fact]
	public async Task ItShouldPageTheFullNameResultsOnceEach() {
		var s = await this._SeedAsync();
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var seen = new List<string>();
		string? cursor = null;

		for (var page = 0; page < 6; page++) {
			using var response = await this._Http.SendWithSessionAsync(
				HttpMethod.Get,
				AuditLogTestHelper.GetFindUrl(cursor: cursor, limit: 1) + $"&q={Uri.EscapeDataString($"Nadia Rivière{s.Marker}")}",
				token
			);
			response.EnsureSuccessStatusCode();
			using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
			seen.AddRange(json.RootElement.GetProperty("data").EnumerateArray().Select(i => i.GetProperty("id").GetString() ?? ""));
			var next = json.RootElement.GetProperty("nextCursor");
			if (next.ValueKind == JsonValueKind.Null) {
				break;
			}
			cursor = next.GetString();
		}

		seen.Should().BeEquivalentTo([s.ActorLogId.ToString(), s.SecondActorLogId.ToString()]);
	}

	private sealed record Scenario(string Marker, Guid ActorLogId, Guid SecondActorLogId, Guid OtherLogId);

	private async Task<Scenario> _SeedAsync() {
		var marker = Guid.NewGuid().ToString("N")[..8];
		var actorId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"nadia-{marker}@example.com", "Nadia", $"Rivière{marker}"
		);
		var karimId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"karim-{marker}@example.com", "Karim", $"Rivière{marker}"
		);
		var first = await AuditLogTestHelper.SeedAuditLogAsync(this._Fixture.Factory, actorId, $"search2.actor.{marker}");
		var second = await AuditLogTestHelper.SeedAuditLogAsync(this._Fixture.Factory, actorId, $"search2.actor2.{marker}");
		var other = await AuditLogTestHelper.SeedAuditLogAsync(
			this._Fixture.Factory, karimId, $"search2.{marker}.done", ipAddress: "203.0.113.7"
		);
		return new Scenario(marker, first, second, other);
	}

	private async Task<List<Guid>> _SearchAsync(string query) {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Get,
			AuditLogTestHelper.GetFindUrl(limit: 100) + $"&q={Uri.EscapeDataString(query)}",
			token
		);
		response.EnsureSuccessStatusCode();
		using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
		return [.. json.RootElement.GetProperty("data").EnumerateArray()
			.Select(item => item.GetProperty("id").GetGuid())];
	}
}
