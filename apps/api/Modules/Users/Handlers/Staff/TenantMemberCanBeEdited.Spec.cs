using System.Net;

using FluentAssertions;

using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

/// <summary>
/// The staff views of an organisation's members say whether a member can be edited
/// (<c>canBeEdited</c>): not for a person who has a live staff account, whom the edit endpoint
/// never finds. The answer is compared with what the real edit then does.
/// </summary>
public sealed class TenantMemberCanBeEditedSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public TenantMemberCanBeEditedSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Theory]
	[InlineData(false)]
	[InlineData(true)]
	public async Task ItShouldAnswerLikeTheEditDoes(bool alsoStaff) {
		var tenantId = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"Member edit {Guid.NewGuid():N}");
		var userId = await this._SeedMemberAsync(tenantId, alsoStaff);
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		var inList = await this._ReadAsync(token, $"/staff/tenants/{tenantId}/users?limit=100", userId);
		var inDetails = await this._ReadAsync(token, $"/staff/tenants/{tenantId}/users/{userId}", userId);
		inList.Should().Be(!alsoStaff);
		inDetails.Should().Be(inList);

		using var edit = new HttpRequestMessage(HttpMethod.Patch, $"/staff/tenants/{tenantId}/users/{userId}")
			.WithSessionToken(token);
		edit.Content = JsonContent.Create(new { firstName = "Renamed" });
		using var response = await this._Http.SendAsync(edit);

		(response.StatusCode != HttpStatusCode.NotFound).Should().Be(inList, $"got {(int)response.StatusCode}");
	}

	private async Task<bool> _ReadAsync(string token, string path, Guid userId) {
		using var request = new HttpRequestMessage(HttpMethod.Get, path).WithSessionToken(token);
		using var response = await this._Http.SendAsync(request);
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
		var text = await response.Content.ReadAsStringAsync();
		using var body = System.Text.Json.JsonDocument.Parse(text);
		var root = body.RootElement;
		if (root.TryGetProperty("data", out var data)) {
			root = data.EnumerateArray().Single(
				item => item.GetProperty("id").GetGuid() == userId
			);
		}

		return root.GetProperty("canBeEdited").GetBoolean();
	}

	private async Task<Guid> _SeedMemberAsync(Guid tenantId, bool alsoStaff) {
		await using var db = this._Fixture.OpenDb();
		var user = new User {
			Email = $"member-{Guid.NewGuid():N}@example.com",
			Password = "hash",
			FirstName = "Target",
			LastName = "Member",
			Status = UserStatus.Active,
			IsVerified = true,
		};
		_ = db.Context.User.Add(user);
		_ = await db.Context.SaveChangesAsync();
		var account = UserAccount.CreateTenantAccount(user.GetRequiredId(), tenantId);
		account.ValidateAccountType();
		_ = db.Context.UserAccount.Add(account);
		if (alsoStaff) {
			_ = db.Context.UserAccount.Add(UserAccount.CreateStaffAccount(user.GetRequiredId()));
		}

		_ = await db.Context.SaveChangesAsync();

		return user.GetRequiredId();
	}
}
