using System.Text.Json;

using FluentAssertions;

using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Invitations.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Invitations.Handlers.Staff;

/// <summary>
/// The staff invitations search finds an invitation by the inviter's full name with the shared
/// people rule (#3108); the invited e-mail still matches the whole text.
/// </summary>
public sealed class FindStaffInvitationsInviterSearchSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public FindStaffInvitationsInviterSearchSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldFindAnInvitationByTheInviterFullNameInEitherOrder() {
		var (marker, nadiaMail, karimMail) = await this._SeedAsync();

		foreach (var query in new[] {
			$"Nadia Rivière{marker}",
			$"Rivière{marker} Nadia",
			$"  nadia   rivière{marker}  ",
			"Nadia",
		}) {
			(await this._SearchAsync(query)).Should().Contain(nadiaMail, $"'{query}'");
		}

		(await this._SearchAsync($"Nadia Karim{marker}")).Should().NotContain(nadiaMail);
		(await this._SearchAsync($"Rivière{marker}")).Should().Contain([nadiaMail, karimMail]);
	}

	[Fact]
	public async Task ItShouldKeepMatchingTheInvitedEmailAndNotTheInviterEmail() {
		var (marker, nadiaMail, _) = await this._SeedAsync();

		(await this._SearchAsync($"{marker}-invited-nadia")).Should().Contain(nadiaMail);
		// The inviter's own e-mail never matched here and still does not.
		(await this._SearchAsync($"inviter-nadia-{marker}")).Should().BeEmpty();
	}

	[Fact]
	public async Task ItShouldTreatWildcardCharactersAsLiterals() {
		var (marker, _, _) = await this._SeedAsync();

		(await this._SearchAsync($"Nadia %")).Should().BeEmpty();
		(await this._SearchAsync($"Rivière{marker} _")).Should().BeEmpty();
	}

	private async Task<(string Marker, string NadiaMail, string KarimMail)> _SeedAsync() {
		var marker = Guid.NewGuid().ToString("N")[..8];
		var nadia = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"inviter-nadia-{marker}@example.com", "Nadia", $"Rivière{marker}"
		);
		var karim = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"inviter-karim-{marker}@example.com", "Karim", $"Rivière{marker}"
		);
		var roleId = await StaffUserTestHelper.GetAnyStaffRoleIdAsync(this._Fixture);
		var nadiaMail = $"{marker}-invited-nadia@example.com";
		var karimMail = $"{marker}-invited-karim@example.com";
		await this._InviteAsync(nadiaMail, roleId, nadia);
		await this._InviteAsync(karimMail, roleId, karim);
		return (marker, nadiaMail, karimMail);
	}

	private async Task _InviteAsync(string email, Guid roleId, Guid inviterId) {
		using var scope = this._Fixture.Factory.Services.CreateScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		_ = await db.Invitation.AddAsync(Invitation.CreateStaffInvitationWithRoles(
			email, [roleId], inviterId, DateTime.UtcNow.AddDays(7), Guid.NewGuid().ToString("N")[..32]
		));
		_ = await db.SaveChangesAsync();
	}

	private async Task<List<string>> _SearchAsync(string query) {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		using var response = await this._Http.SendWithSessionAsync(
			HttpMethod.Get,
			PathUtils.Join(
				Routes.Staff.Root,
				Routes.Invitations.ForStaff.Root,
				Routes.Invitations.ForStaff.Find
			) + $"?limit=100&q={Uri.EscapeDataString(query)}",
			token
		);
		response.EnsureSuccessStatusCode();
		using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
		return [.. json.RootElement.GetProperty("data").EnumerateArray()
			.Select(item => item.GetProperty("email").GetString() ?? "")];
	}
}
