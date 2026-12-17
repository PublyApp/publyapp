using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Users.Audit;
using PublyApp.Api.Modules.Users.Entities;
using PublyApp.Api.Modules.Users.Handlers.Staff;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Tenant;

// Suspend, reactivate and remove share one rule set (tenant from the auth context, self-action
// refusal, 404 for a non-member), so the shared cases run as theories over the three routes.
// Every spec seeds its own tenant, so none of them touches the shared Acme/TechStart data.
public sealed class TenantMemberLifecycleForTenantSpec : IClassFixture<ApiFixture> {
	public enum LifecycleAction { Suspend, Reactivate, Remove }

	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public TenantMemberLifecycleForTenantSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	public static TheoryData<LifecycleAction> AllActions {
		get {
			return new TheoryData<LifecycleAction> {
				LifecycleAction.Suspend,
				LifecycleAction.Reactivate,
				LifecycleAction.Remove,
			};
		}
	}

	[Fact]
	public async Task ItShouldSuspendAMemberAndAuditTheTenantActor() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Members.SUSPEND.Key);
		var target = await this._SeedMemberAsync(tenantId);
		var startedAt = DateTime.UtcNow.AddSeconds(-1);

		using var response = await this._SendAsync(LifecycleAction.Suspend, actor, tenantId, target.UserId);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var body = await response.Content.ReadFromJsonAsync<SuspendTenantUserResult>();
		Assert.NotNull(body);
		body.Status.Should().Be(TenantUserStatus.Suspended);
		(await this._AccountStatusAsync(tenantId, target.UserId)).Should().Be(AccountStatus.Suspended);
		await this._ShouldHaveAuditedAsync(UserAuditActions.Tenant.User.Suspended, startedAt, actor, target);
	}

	[Fact]
	public async Task ItShouldReactivateASuspendedMemberAndAuditTheTenantActor() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Members.SUSPEND.Key);
		var target = await this._SeedMemberAsync(tenantId);
		await this._SuspendAsync(tenantId, target.UserId);
		var startedAt = DateTime.UtcNow.AddSeconds(-1);

		using var response = await this._SendAsync(LifecycleAction.Reactivate, actor, tenantId, target.UserId);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var body = await response.Content.ReadFromJsonAsync<ReactivateTenantUserResult>();
		Assert.NotNull(body);
		body.Status.Should().Be(TenantUserStatus.Active);
		(await this._AccountStatusAsync(tenantId, target.UserId)).Should().Be(AccountStatus.Active);
		await this._ShouldHaveAuditedAsync(UserAuditActions.Tenant.User.Reactivated, startedAt, actor, target);
	}

	[Fact]
	public async Task ItShouldRemoveAMemberAndAuditTheTenantActor() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Members.REMOVE.Key);
		var target = await this._SeedMemberAsync(tenantId);
		var startedAt = DateTime.UtcNow.AddSeconds(-1);

		using var response = await this._SendAsync(LifecycleAction.Remove, actor, tenantId, target.UserId);

		response.StatusCode.Should().Be(HttpStatusCode.NoContent);
		(await this._IsMemberAsync(tenantId, target.UserId)).Should().BeFalse();
		await this._ShouldHaveAuditedAsync(UserAuditActions.Tenant.User.Removed, startedAt, actor, target);
	}

	[Theory]
	[MemberData(nameof(TenantMemberLifecycleForTenantSpec.AllActions))]
	public async Task ItShouldRefuseAMemberWithoutThePermissionOfTheRoute(LifecycleAction action) {
		var tenantId = await this._SeedTenantAsync();
		var viewer = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Members.VIEW.Key);
		var target = await this._SeedMemberAsync(tenantId);

		using var response = await this._SendAsync(action, viewer, tenantId, target.UserId);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		(await this._IsMemberAsync(tenantId, target.UserId)).Should().BeTrue();
		(await this._AccountStatusAsync(tenantId, target.UserId)).Should().Be(AccountStatus.Active);
	}

	[Theory]
	[MemberData(nameof(TenantMemberLifecycleForTenantSpec.AllActions))]
	public async Task ItShouldRefuseAForgedTenantHeaderPointingAtAnotherTenant(LifecycleAction action) {
		var tenantId = await this._SeedTenantAsync();
		var otherTenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, TenantMemberLifecycleForTenantSpec._KeyOf(action));
		var victim = await this._SeedMemberAsync(otherTenantId);

		using var response = await this._SendAsync(action, actor, otherTenantId, victim.UserId);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		(await this._AccountStatusAsync(otherTenantId, victim.UserId)).Should().Be(AccountStatus.Active);
		(await this._IsMemberAsync(otherTenantId, victim.UserId)).Should().BeTrue();
	}

	[Theory]
	[MemberData(nameof(TenantMemberLifecycleForTenantSpec.AllActions))]
	public async Task ItShouldAnswerNotFoundWhenTheTargetIsNotAMemberOfThisTenant(LifecycleAction action) {
		var tenantId = await this._SeedTenantAsync();
		var otherTenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, TenantMemberLifecycleForTenantSpec._KeyOf(action));
		var outsider = await this._SeedMemberAsync(otherTenantId);

		using var response = await this._SendAsync(action, actor, tenantId, outsider.UserId);

		response.StatusCode.Should().Be(HttpStatusCode.NotFound);
		(await this._IsMemberAsync(otherTenantId, outsider.UserId)).Should().BeTrue();
	}

	[Theory]
	[MemberData(nameof(TenantMemberLifecycleForTenantSpec.AllActions))]
	public async Task ItShouldRefuseActingOnYourOwnAccount(LifecycleAction action) {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, TenantMemberLifecycleForTenantSpec._KeyOf(action));

		using var response = await this._SendAsync(action, actor, tenantId, actor.UserId);

		response.StatusCode.Should().Be(HttpStatusCode.Conflict);
		await response.ShouldBeProblemAsync(ResponseKeys.CannotActOnYourself.Value);
		(await this._IsMemberAsync(tenantId, actor.UserId)).Should().BeTrue();
		(await this._AccountStatusAsync(tenantId, actor.UserId)).Should().Be(AccountStatus.Active);
	}

	[Theory]
	[MemberData(nameof(TenantMemberLifecycleForTenantSpec.AllActions))]
	public async Task ItShouldReturnUnauthorizedWhenAnonymous(LifecycleAction action) {
		var tenantId = await this._SeedTenantAsync();

		using var response = await this._SendAsync(action, null, tenantId, Guid.NewGuid());

		response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
	}

	[Theory]
	[InlineData(LifecycleAction.Suspend)]
	[InlineData(LifecycleAction.Remove)]
	public async Task ItShouldRefuseAMemberWithoutFullAccessActingOnANonLastOwner(LifecycleAction action) {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, TenantMemberLifecycleForTenantSpec._KeyOf(action));
		var owner = await this._SeedMemberAsync(tenantId, fullAccess: true);
		_ = await this._SeedMemberAsync(tenantId, fullAccess: true);

		using var response = await this._SendAsync(action, actor, tenantId, owner.UserId);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		await response.ShouldBeProblemAsync(ResponseKeys.CannotActOnOwner.Value);
		(await this._IsMemberAsync(tenantId, owner.UserId)).Should().BeTrue();
		(await this._AccountStatusAsync(tenantId, owner.UserId)).Should().Be(AccountStatus.Active);
	}

	[Theory]
	[InlineData(LifecycleAction.Suspend, HttpStatusCode.OK)]
	[InlineData(LifecycleAction.Remove, HttpStatusCode.NoContent)]
	public async Task ItShouldLetAnOwnerActOnAnotherOwner(LifecycleAction action, HttpStatusCode expected) {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, fullAccess: true);
		var other = await this._SeedMemberAsync(tenantId, fullAccess: true);

		using var response = await this._SendAsync(action, actor, tenantId, other.UserId);

		response.StatusCode.Should().Be(expected);
	}

	[Fact]
	public async Task ItShouldRefuseAMemberWithoutFullAccessReactivatingASuspendedOwner() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Members.SUSPEND.Key);
		var owner = await this._SeedMemberAsync(tenantId, fullAccess: true);
		_ = await this._SeedMemberAsync(tenantId, fullAccess: true);
		await this._SuspendAsync(tenantId, owner.UserId);

		using var response = await this._SendAsync(LifecycleAction.Reactivate, actor, tenantId, owner.UserId);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		await response.ShouldBeProblemAsync(ResponseKeys.CannotActOnOwner.Value);
		(await this._AccountStatusAsync(tenantId, owner.UserId)).Should().Be(AccountStatus.Suspended);
	}

	[Fact]
	public async Task ItShouldLetAnOwnerReactivateAnotherOwner() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, fullAccess: true);
		var other = await this._SeedMemberAsync(tenantId, fullAccess: true);
		await this._SuspendAsync(tenantId, other.UserId);

		using var response = await this._SendAsync(LifecycleAction.Reactivate, actor, tenantId, other.UserId);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		(await this._AccountStatusAsync(tenantId, other.UserId)).Should().Be(AccountStatus.Active);
	}

	// Suspending an already suspended Owner answers 409 already-suspended before any rule runs
	// (nothing to change, nothing disclosed beyond the state), so only the removal applies.
	[Fact]
	public async Task ItShouldRefuseAMemberWithoutFullAccessRemovingASuspendedOwner() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Members.REMOVE.Key);
		var owner = await this._SeedMemberAsync(tenantId, fullAccess: true);
		_ = await this._SeedMemberAsync(tenantId, fullAccess: true);
		await this._SuspendAsync(tenantId, owner.UserId);

		using var response = await this._SendAsync(LifecycleAction.Remove, actor, tenantId, owner.UserId);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		await response.ShouldBeProblemAsync(ResponseKeys.CannotActOnOwner.Value);
		(await this._IsMemberAsync(tenantId, owner.UserId)).Should().BeTrue();
		(await this._AccountStatusAsync(tenantId, owner.UserId)).Should().Be(AccountStatus.Suspended);
	}

	[Fact]
	public async Task ItShouldAnswerConflictWhenTheMemberIsAlreadySuspended() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Members.SUSPEND.Key);
		var target = await this._SeedMemberAsync(tenantId);
		await this._SuspendAsync(tenantId, target.UserId);

		using var response = await this._SendAsync(LifecycleAction.Suspend, actor, tenantId, target.UserId);

		response.StatusCode.Should().Be(HttpStatusCode.Conflict);
		await response.ShouldBeProblemAsync(ResponseKeys.UserAlreadySuspended.Value);
	}

	[Fact]
	public async Task ItShouldAnswerConflictWhenTheMemberIsNotSuspended() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Members.SUSPEND.Key);
		var target = await this._SeedMemberAsync(tenantId);

		using var response = await this._SendAsync(LifecycleAction.Reactivate, actor, tenantId, target.UserId);

		response.StatusCode.Should().Be(HttpStatusCode.Conflict);
		await response.ShouldBeProblemAsync(ResponseKeys.UserNotSuspended.Value);
	}

	private sealed record Member(Guid UserId, string Email, string Token);

	private static string _KeyOf(LifecycleAction action) {
		return action == LifecycleAction.Remove
			? AppPermissions.Tenant.Members.REMOVE.Key
			: AppPermissions.Tenant.Members.SUSPEND.Key;
	}

	private static string _Url(LifecycleAction action, Guid targetUserId) {
		var segment = action switch {
			LifecycleAction.Suspend => Routes.Users.ForTenant.Suspend,
			LifecycleAction.Reactivate => Routes.Users.ForTenant.Reactivate,
			LifecycleAction.Remove => Routes.Users.ForTenant.Delete,
			_ => throw new ArgumentOutOfRangeException(nameof(action)),
		};
		return PathUtils.Join(
			Routes.Tenant.Root,
			Routes.Users.ForTenant.Root,
			segment.Replace("{userId}", targetUserId.ToString())
		);
	}

	private async Task<HttpResponseMessage> _SendAsync(
		LifecycleAction action,
		Member? member,
		Guid tenantId,
		Guid targetUserId
	) {
		var method = action == LifecycleAction.Remove ? HttpMethod.Delete : HttpMethod.Post;
		using var request = new HttpRequestMessage(
			method,
			TenantMemberLifecycleForTenantSpec._Url(action, targetUserId)
		);
		if (member is not null) {
			_ = request.WithSessionToken(member.Token);
		}
		_ = request.WithTenantId(tenantId);
		return await this._Http.SendAsync(request);
	}

	private Task<Guid> _SeedTenantAsync() {
		return TenantTestHelper.SeedTenantAsync(this._Fixture, $"Member lifecycle {Guid.NewGuid():N}");
	}

	private async Task<Member> _SeedMemberAsync(
		Guid tenantId,
		string? permissionKey = null,
		bool fullAccess = false
	) {
		var email = await TenantMemberTestHelper.SeedMemberAsync(
			this._Fixture,
			tenantId,
			permissionKey is null ? [] : [permissionKey]
		);
		await using var db = this._Fixture.OpenDb();
		var userId = await db.Context.User
			.Where(u => u.Email == email)
			.Select(u => u.GetRequiredId())
			.SingleAsync();
		if (fullAccess) {
			var accountId = await db.Context.UserAccount
				.Where(a => a.UserId == userId && a.TenantId == tenantId)
				.Select(a => a.GetRequiredId())
				.SingleAsync();
			await FullAccessRoleTestHelper.MakeTenantFullAccessAsync(db.Context, tenantId, accountId);
		}
		return new Member(
			userId,
			email,
			await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword)
		);
	}

	private async Task _SuspendAsync(Guid tenantId, Guid userId) {
		await using var db = this._Fixture.OpenDb();
		_ = await db.Context.UserAccount
			.Where(a => a.TenantId == tenantId && a.UserId == userId)
			.ExecuteUpdateAsync(s => s.SetProperty(a => a.Status, AccountStatus.Suspended));
	}

	private async Task<AccountStatus> _AccountStatusAsync(Guid tenantId, Guid userId) {
		await using var db = this._Fixture.OpenDb();
		return await db.Context.UserAccount
			.AsNoTracking()
			.Where(a => a.TenantId == tenantId && a.UserId == userId)
			.Select(a => a.Status)
			.SingleAsync();
	}

	private async Task<bool> _IsMemberAsync(Guid tenantId, Guid userId) {
		await using var db = this._Fixture.OpenDb();
		return await db.Context.UserAccount
			.Where(UserAccount.IsLiveTenantMembership)
			.AnyAsync(a => a.TenantId == tenantId && a.UserId == userId);
	}

	private async Task _ShouldHaveAuditedAsync(
		string action,
		DateTime startedAt,
		Member actor,
		Member target
	) {
		await using var db = this._Fixture.OpenDb();
		var audit = await AuditLogTestHelper.GetLatestForActionAsync(
			db.Context,
			action,
			startedAt,
			actor.UserId
		);
		audit.TargetId.Should().Be(target.UserId);
	}
}
