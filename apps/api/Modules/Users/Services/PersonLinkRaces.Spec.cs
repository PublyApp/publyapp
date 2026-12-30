using System.Net;
using System.Text.Json;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Users.Services;

// Two operations give an account to the same person at the same time. The spec holds the person's
// row, parks both on it in a known order, then lets them run: the second must see the first.
public sealed class PersonLinkRacesSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public PersonLinkRacesSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Theory]
	[InlineData(true)]
	[InlineData(false)]
	public async Task ItShouldKeepOneKindOfAccountWhenAStaffRoleWithPeopleRacesALink(bool staffFirst) {
		var tenantId = await this._SeedTenantAsync();
		var (userId, email) = await this._SeedMemberAsync(await this._SeedTenantAsync());
		await this._RemoveAccountsAsync(userId);

		await using var adminDb = this._Fixture.OpenDb();
		var adminId = await adminDb.Context.User
			.Where(user => user.Email == TestConstants.StaffAdminEmail)
			.Select(user => user.GetRequiredId())
			.FirstAsync();
		var staff = () => this._InScopeAsync(services =>
			services.GetRequiredService<IStaffRoleAsStaffService>().CreateStaffRoleAsync(new CreateStaffRoleArgs(
				$"Link race {Guid.NewGuid():N}", null, [AppPermissions.Staff.Roles.GET_FOR_STAFF.Key], [email], adminId, null, null
			))
		);
		var link = () => this._InScopeAsync(services =>
			services.GetRequiredService<ITenantUserCompanyMembershipService>()
				.AssignTenantUserCompaniesForStaffAsync(new AssignTenantUserCompaniesArgs(userId, [tenantId]))
		);

		CreateStaffRoleResult staffResult;
		TenantUserCompanyBulkActionResult linkResult;
		if (staffFirst) {
			(staffResult, linkResult) = await this._RunInOrderAsync(userId, staff, link);
		} else {
			(linkResult, staffResult) = await this._RunInOrderAsync(userId, link, staff);
		}

		(staffResult is CreateStaffRoleResult.Success).Should().Be(staffFirst);
		linkResult.SucceededCount.Should().Be(staffFirst ? 0 : 1);
		await using var db = this._Fixture.OpenDb();
		var scopes = await db.Context.UserAccount.AsNoTracking()
			.Where(account => account.UserId == userId && !account.IsDeleted)
			.Select(account => account.Scope)
			.ToListAsync();
		scopes.Should().Equal(staffFirst ? AccountScope.Staff : AccountScope.Tenant);
	}

	[Theory]
	[InlineData(false)]
	[InlineData(true)]
	public async Task ItShouldReportAlreadyAssignedWhenAnAcceptanceWinsAgainstALink(bool wasRemoved) {
		var race = await this._SeedAcceptAndLinkAsync(wasRemoved);

		var (accept, link) = await this._RunInOrderAsync(race.UserId, race.Accept, race.Link);
		using var acceptResponse = accept;
		using var linkResponse = link;

		acceptResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		linkResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		using var body = JsonDocument.Parse(await linkResponse.Content.ReadAsStringAsync());
		var failure = body.RootElement.GetProperty("failedItems").EnumerateArray().Single();
		failure.GetProperty("error").GetString().Should().Be("Already assigned");
		failure.GetProperty("translationKey").GetString()
			.Should().Be(ResponseKeys.UserAlreadyMemberOfTenant.Value);
		await this._AssertOneMembershipAsync(race.UserId, race.TenantId);
	}

	// With one place, the link itself takes it: the person is a member, not refused for lack of room.
	[Theory]
	[InlineData(10)]
	[InlineData(1)]
	public async Task ItShouldAnswerConflictWhenALinkWinsAgainstAnAcceptance(int maxUsers) {
		var race = await this._SeedAcceptAndLinkAsync(wasRemoved: false, maxUsers);

		var (link, accept) = await this._RunInOrderAsync(race.UserId, race.Link, race.Accept);
		using var linkResponse = link;
		using var acceptResponse = accept;

		linkResponse.StatusCode.Should().Be(HttpStatusCode.OK);
		acceptResponse.StatusCode.Should().Be(HttpStatusCode.Conflict);
		await acceptResponse.ShouldBeProblemAsync(ResponseKeys.UserAlreadyMemberOfTenant.Value);
		await this._AssertOneMembershipAsync(race.UserId, race.TenantId);
	}

	[Fact]
	public async Task ItShouldAnswerConflictWhenAMemberAcceptsAnInvitationToTheirOrganisation() {
		var tenantId = await this._SeedTenantAsync();
		var (_, email) = await this._SeedMemberAsync(tenantId);
		var invitationToken = await this._SeedInvitationAsync(tenantId, email);
		var userToken = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);

		using var response = await this._PostAsync(
			Routes.Invitations.Anonymous.AcceptByTokenFn(invitationToken),
			userToken,
			new { useExistingAccount = true }
		);

		response.StatusCode.Should().Be(HttpStatusCode.Conflict);
		await response.ShouldBeProblemAsync(ResponseKeys.UserAlreadyMemberOfTenant.Value);
	}

	// The acceptance finds no user, then waits on the unique e-mail another transaction inserted.
	[Fact]
	public async Task ItShouldRefuseAnAcceptanceWhenItsUserIsCreatedMeanwhile() {
		var tenantId = await this._SeedTenantAsync();
		var email = $"link-race-new-{Guid.NewGuid():N}@example.com";
		var token = await this._SeedInvitationAsync(tenantId, email);
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		await using var hold = await db.Database.BeginTransactionAsync();
		var user = new User { Email = email, Password = "hash", Status = UserStatus.Active };
		await db.User.AddAsync(user);
		await db.SaveChangesAsync();
		await db.UserAccount.AddAsync(UserAccount.CreateStaffAccount(user.GetRequiredId()));
		await db.SaveChangesAsync();

		var accept = this._Http.PostAsJsonAsync(
			Routes.Invitations.Anonymous.AcceptByTokenFn(token),
			new { firstName = "Ada", lastName = "Lovelace", password = "StrongPass!123" }
		);
		await PostgresLockBarrier.WaitUntilBlockedAsync(
			this._Fixture.Factory.Services, 1, await PostgresLockBarrier.GetBackendPidAsync(db)
		);
		await hold.CommitAsync();

		using var response = await accept;
		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync(ResponseKeys.UserHasStaffAccount.Value);
	}

	// Parks both operations on the person's row, the first one ahead of the second, then lets go.
	private async Task<(T1, T2)> _RunInOrderAsync<T1, T2>(
		Guid userId,
		Func<Task<T1>> first,
		Func<Task<T2>> second
	) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		await using var hold = await db.Database.BeginTransactionAsync();
		await TenantMembershipLockOrder.LockUserIdentityRowsAsync(db, [userId], default);
		var holdPid = await PostgresLockBarrier.GetBackendPidAsync(db);

		var firstTask = Task.Run(first);
		await PostgresLockBarrier.WaitUntilBlockedAsync(this._Fixture.Factory.Services, 1, holdPid);
		var secondTask = Task.Run(second);
		await PostgresLockBarrier.WaitUntilBlockedAsync(this._Fixture.Factory.Services, 2, holdPid);
		await hold.CommitAsync();

		return (await firstTask, await secondTask);
	}

	private async Task<T> _InScopeAsync<T>(Func<IServiceProvider, Task<T>> act) {
		await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
		return await act(scope.ServiceProvider);
	}

	private sealed record AcceptAndLink(
		Guid UserId,
		Guid TenantId,
		Func<Task<HttpResponseMessage>> Accept,
		Func<Task<HttpResponseMessage>> Link
	);

	private async Task<AcceptAndLink> _SeedAcceptAndLinkAsync(bool wasRemoved, int maxUsers = 10) {
		var tenantId = await this._SeedTenantAsync(maxUsers);
		var (userId, email) = await this._SeedMemberAsync(await this._SeedTenantAsync());
		if (wasRemoved) {
			await using var db = this._Fixture.OpenDb();
			var removed = UserAccount.CreateTenantAccount(userId, tenantId);
			await db.Context.UserAccount.AddAsync(removed);
			await db.Context.SaveChangesAsync();
			removed.IsDeleted = true;
			removed.DeletedAt = DateTime.UtcNow;
			await db.Context.SaveChangesAsync();
		}

		var invitationToken = await this._SeedInvitationAsync(tenantId, email);
		var userToken = await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword);
		var staffToken = await this._AuthClient.LoginAsStaffAdminAsync();

		return new AcceptAndLink(
			userId,
			tenantId,
			() => this._PostAsync(
				Routes.Invitations.Anonymous.AcceptByTokenFn(invitationToken),
				userToken,
				new { useExistingAccount = true }
			),
			() => this._PostAsync(
				PathUtils.Join(Routes.Staff.Root, $"/tenant-users/{userId}/companies"),
				staffToken,
				new { tenantIds = new[] { tenantId } }
			)
		);
	}

	private async Task<HttpResponseMessage> _PostAsync(string url, string sessionToken, object body) {
		using var request = new HttpRequestMessage(HttpMethod.Post, url).WithSessionToken(sessionToken);
		request.Content = JsonContent.Create(body);
		return await this._Http.SendAsync(request);
	}

	private Task<Guid> _SeedTenantAsync(int maxUsers = 10) {
		return TenantTestHelper.SeedTenantAsync(this._Fixture, $"Link race {Guid.NewGuid():N}", maxUsers: maxUsers);
	}

	private async Task<(Guid UserId, string Email)> _SeedMemberAsync(Guid tenantId) {
		var email = await TenantMemberTestHelper.SeedMemberAsync(this._Fixture, tenantId, []);
		await using var db = this._Fixture.OpenDb();
		var user = await db.Context.User.AsNoTracking().SingleAsync(u => u.Email == email);
		return (user.GetRequiredId(), email);
	}

	private async Task<string> _SeedInvitationAsync(Guid tenantId, string email) {
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(
			this._Fixture, tenantId, email
		);
		await using var db = this._Fixture.OpenDb();
		return (await db.Context.Invitation.AsNoTracking().SingleAsync(i => i.Id == invitationId)).Token;
	}

	private async Task _RemoveAccountsAsync(Guid userId) {
		await using var db = this._Fixture.OpenDb();
		foreach (var account in await db.Context.UserAccount.Where(a => a.UserId == userId).ToListAsync()) {
			account.IsDeleted = true;
			account.DeletedAt = DateTime.UtcNow;
		}

		await db.Context.SaveChangesAsync();
	}

	private async Task _AssertOneMembershipAsync(Guid userId, Guid tenantId) {
		await using var db = this._Fixture.OpenDb();
		(await db.Context.UserAccount.AsNoTracking()
			.CountAsync(account => account.UserId == userId
				&& account.TenantId == tenantId
				&& !account.IsDeleted))
			.Should().Be(1);
	}
}
