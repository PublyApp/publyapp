using System.Text.Json;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

/// <summary>
/// Assignment resolution answers "does this person hold the role", the question the assign
/// endpoints answer with "already assigned", suspended or not (#3105). Both twins, one rule:
/// every non-deleted holder resolves as assigned, a deleted one does not.
/// </summary>
public sealed class RoleHoldersResolutionSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public RoleHoldersResolutionSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Theory]
	[InlineData(UserStatus.Active, AccountStatus.Active, false, true)]
	[InlineData(UserStatus.Suspended, AccountStatus.Active, false, true)]
	[InlineData(UserStatus.Active, AccountStatus.Suspended, false, true)]
	[InlineData(UserStatus.Active, AccountStatus.Active, true, false)]
	public async Task ItShouldResolveAStaffRoleHolderAsAssignedUnlessDeleted(
		UserStatus userStatus,
		AccountStatus accountStatus,
		bool isDeleted,
		bool expectedAssigned
	) {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"holder-{Guid.NewGuid():N}@example.com", status: userStatus
		);
		await using var db = this._Fixture.OpenDb();
		var account = await db.Context.UserAccount
			.FirstAsync(a => a.UserId == userId && a.Scope == AccountScope.Staff);
		account.Status = accountStatus;
		account.IsDeleted = isDeleted;
		var role = Role.CreateStaffRole("Holders " + Guid.NewGuid().ToString("N")[..8], "Resolution spec");
		_ = db.Context.Role.Add(role);
		_ = await db.Context.SaveChangesAsync();
		_ = db.Context.UserAccountRole.Add(new UserAccountRole {
			UserAccountId = account.GetRequiredId(),
			RoleId = role.GetRequiredId(),
		});
		_ = await db.Context.SaveChangesAsync();

		var url = PathUtils.Join(
			Routes.Staff.Root,
			Routes.Roles.ForStaff.Root,
			Routes.Roles.ForStaff.Users.ResolveAssignmentFn(role.GetRequiredId().ToString())
		);

		(await this._ResolveAsync(url, token, new { userIds = new[] { userId } }, "userId"))
			.Should().Be(expectedAssigned);
	}

	[Theory]
	[InlineData(UserStatus.Active, AccountStatus.Active, false, true)]
	[InlineData(UserStatus.Suspended, AccountStatus.Active, false, true)]
	[InlineData(UserStatus.Active, AccountStatus.Suspended, false, true)]
	[InlineData(UserStatus.Active, AccountStatus.Active, true, false)]
	public async Task ItShouldResolveAnOrganisationRoleHolderAsAssignedUnlessDeleted(
		UserStatus userStatus,
		AccountStatus accountStatus,
		bool isDeleted,
		bool expectedAssigned
	) {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantId = await TenantTestHelper.GetTenantIdByNameAsync(
			this._Http, token, SeedConstants.Tenants.AcmeName
		);
		await using var db = this._Fixture.OpenDb();
		var user = new User {
			Email = $"holder-{Guid.NewGuid():N}@example.com",
			Password = "hash",
			FirstName = "Holder",
			LastName = "Member",
			Status = userStatus,
			IsVerified = true,
		};
		_ = db.Context.User.Add(user);
		_ = await db.Context.SaveChangesAsync();
		var account = UserAccount.CreateTenantAccount(user.GetRequiredId(), tenantId);
		account.ValidateAccountType();
		account.Status = accountStatus;
		_ = db.Context.UserAccount.Add(account);
		var role = Role.CreateTenantRole(tenantId, "Holders " + Guid.NewGuid().ToString("N")[..8], "Resolution spec");
		role.ValidateRoleType();
		_ = db.Context.Role.Add(role);
		_ = await db.Context.SaveChangesAsync();
		_ = db.Context.UserAccountRole.Add(new UserAccountRole {
			UserAccountId = account.GetRequiredId(),
			RoleId = role.GetRequiredId(),
		});
		_ = await db.Context.SaveChangesAsync();
		if (isDeleted) {
			account.IsDeleted = true;
			account.DeletedAt = DateTime.UtcNow;
			_ = await db.Context.SaveChangesAsync();
		}

		var url = PathUtils.Join(
			Routes.Staff.Root,
			Routes.Roles.ForTenantAsStaff.RootFn(tenantId.ToString()),
			Routes.Roles.ForTenantAsStaff.Users.ResolveAssignmentFn(role.GetRequiredId().ToString())
		);

		(await this._ResolveAsync(url, token, new { userAccountIds = new[] { account.GetRequiredId() } }, "userAccountId"))
			.Should().Be(expectedAssigned);
	}

	private async Task<bool> _ResolveAsync(string url, string token, object body, string idProperty) {
		using var request = new HttpRequestMessage(HttpMethod.Post, url).WithSessionToken(token);
		request.Content = JsonContent.Create(body);
		using var response = await this._Http.SendAsync(request);
		response.EnsureSuccessStatusCode();
		using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
		var item = json.RootElement.GetProperty("assignments").EnumerateArray().Single();
		item.TryGetProperty(idProperty, out _).Should().BeTrue();
		return item.GetProperty("isAssigned").GetBoolean();
	}
}
