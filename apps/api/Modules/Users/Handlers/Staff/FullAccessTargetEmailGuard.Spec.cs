using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

/// <summary>
/// Changing the e-mail of a full-access member asks for full access, wherever that member holds
/// it (any organisation, or staff): the same rule as for a staff account.
/// </summary>
public sealed class FullAccessTargetEmailGuardSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public FullAccessTargetEmailGuardSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	public enum Holder {
		OwnerOfTheOrganisationInTheRoute,
		OwnerOfAnotherOrganisationOnly,
		StaffFullAccessWithAMembership,
	}

	[Theory]
	[InlineData(Holder.OwnerOfTheOrganisationInTheRoute)]
	[InlineData(Holder.OwnerOfAnotherOrganisationOnly)]
	[InlineData(Holder.StaffFullAccessWithAMembership)]
	public async Task ItShouldRefuseAStaffMemberWithoutFullAccess(Holder holder) {
		var (userId, email) = await this._SeedAsync(holder);
		var token = await this._LimitedTokenAsync();

		using var response = await this._ChangeEmailAsync(token, userId, $"changed-{Guid.NewGuid():N}@example.com");

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		var problem = await response.Content.ReadFromJsonAsync<AppProblemDetails>();
		Assert.NotNull(problem);
		problem.TranslationKey.Should().Be(ResponseKeys.FullAccessAccountProtected);
		(await this._EmailOfAsync(userId)).Should().Be(email);
	}

	[Fact]
	public async Task ItShouldLetAFullAccessStaffMemberChangeIt() {
		var (userId, _) = await this._SeedAsync(Holder.OwnerOfAnotherOrganisationOnly);
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var changed = $"changed-{Guid.NewGuid():N}@example.com";

		using var response = await this._ChangeEmailAsync(token, userId, changed);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		(await this._EmailOfAsync(userId)).Should().Be(changed);
	}

	[Fact]
	public async Task ItShouldKeepOrdinaryMembersOpenToTheRoutePermission() {
		var (userId, _) = await this._SeedAsync(null);
		var token = await this._LimitedTokenAsync();
		var changed = $"changed-{Guid.NewGuid():N}@example.com";

		using var response = await this._ChangeEmailAsync(token, userId, changed);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		(await this._EmailOfAsync(userId)).Should().Be(changed);
	}

	private async Task<HttpResponseMessage> _ChangeEmailAsync(string token, Guid userId, string email) {
		using var request = new HttpRequestMessage(
			HttpMethod.Patch,
			PathUtils.Join(Routes.Staff.Root, Routes.Users.ForTenantUsersAsStaff.UpdateEmailFn(userId.ToString()))
		).WithSessionToken(token);
		request.Content = JsonContent.Create(new { email });
		return await this._Http.SendAsync(request);
	}

	private async Task<(Guid UserId, string Email)> _SeedAsync(Holder? holder) {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var acme = await TenantTestHelper.GetTenantIdByNameAsync(this._Http, token, SeedConstants.Tenants.AcmeName);
		var other = await TenantTestHelper.GetTenantIdByNameAsync(this._Http, token, SeedConstants.Tenants.TechStartName);
		var email = $"target-{Guid.NewGuid():N}@example.com";
		await using var db = this._Fixture.OpenDb();
		var user = new User {
			Email = email,
			Password = "hash",
			FirstName = "Target",
			LastName = "Member",
			Status = UserStatus.Active,
			IsVerified = true,
		};
		_ = db.Context.User.Add(user);
		_ = await db.Context.SaveChangesAsync();
		var userId = user.GetRequiredId();

		var inRoute = UserAccount.CreateTenantAccount(userId, acme);
		inRoute.ValidateAccountType();
		_ = db.Context.UserAccount.Add(inRoute);
		_ = await db.Context.SaveChangesAsync();

		if (holder is Holder.OwnerOfTheOrganisationInTheRoute) {
			await FullAccessRoleTestHelper.AssignAsync(
				db.Context, inRoute.GetRequiredId(), await FullAccessRoleTestHelper.EnsureTenantRoleAsync(db.Context, acme)
			);
		}
		if (holder is Holder.OwnerOfAnotherOrganisationOnly) {
			var elsewhere = UserAccount.CreateTenantAccount(userId, other);
			elsewhere.ValidateAccountType();
			_ = db.Context.UserAccount.Add(elsewhere);
			_ = await db.Context.SaveChangesAsync();
			await FullAccessRoleTestHelper.AssignAsync(
				db.Context, elsewhere.GetRequiredId(), await FullAccessRoleTestHelper.EnsureTenantRoleAsync(db.Context, other)
			);
		}
		if (holder is Holder.StaffFullAccessWithAMembership) {
			var staff = UserAccount.CreateStaffAccount(userId);
			_ = db.Context.UserAccount.Add(staff);
			_ = await db.Context.SaveChangesAsync();
			await FullAccessRoleTestHelper.AssignAsync(
				db.Context, staff.GetRequiredId(), await FullAccessRoleTestHelper.EnsureStaffRoleAsync(db.Context)
			);
		}

		return (userId, email);
	}

	private async Task<string> _EmailOfAsync(Guid userId) {
		await using var db = this._Fixture.OpenDb();
		return await db.Context.User.Where(u => u.Id == userId).Select(u => u.Email).FirstAsync();
	}

	// Only the permission of the route: a 403 can only come from the full-access check.
	private async Task<string> _LimitedTokenAsync() {
		var email = $"limited-{Guid.NewGuid():N}@example.com";
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(this._Fixture, email);
		await using var db = this._Fixture.OpenDb();
		var account = await db.Context.UserAccount
			.FirstAsync(a => a.UserId == userId && a.Scope == AccountScope.Staff && !a.IsDeleted);
		var role = Role.CreateStaffRole("limited-" + Guid.NewGuid().ToString("N")[..8], "Target guard spec actor");
		_ = db.Context.Role.Add(role);
		_ = await db.Context.SaveChangesAsync();
		_ = db.Context.RolePermission.Add(new RolePermission {
			RoleId = role.GetRequiredId(),
			PermissionKey = AppPermissions.Staff.Users.UPDATE_FOR_TENANT.Key,
		});
		_ = db.Context.UserAccountRole.Add(new UserAccountRole { UserAccountId = account.GetRequiredId(), RoleId = role.GetRequiredId() });
		_ = await db.Context.SaveChangesAsync();
		return await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
	}
}
