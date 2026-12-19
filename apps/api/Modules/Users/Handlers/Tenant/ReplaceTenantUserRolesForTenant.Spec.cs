using System.Globalization;
using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Roles.Audit;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Services;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Tenant;

// Every spec seeds its own tenant, so none of them touches the shared Acme/TechStart data.
public sealed class ReplaceTenantUserRolesForTenantSpec : IClassFixture<ApiFixture> {
	private static readonly string[] _GatePermissions = [
		AppPermissions.Tenant.Members.MANAGE.Key,
		AppPermissions.Tenant.Roles.ASSIGN_MEMBERS.Key,
	];

	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public ReplaceTenantUserRolesForTenantSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldReplaceTheWholeSetAndAuditEachRoleWithTheTenantActor() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var (kept, dropped, added) = (await this._SeedRoleAsync(tenantId), await this._SeedRoleAsync(tenantId), await this._SeedRoleAsync(tenantId));
		var target = await this._SeedMemberAsync(tenantId);
		await this._AssignAsync(tenantId, target.UserId, kept, dropped);
		var startedAt = DateTime.UtcNow.AddSeconds(-1);

		using var response = await this._PutAsync(actor, tenantId, target.UserId, [kept, added]);

		response.StatusCode.Should().Be(HttpStatusCode.NoContent);
		(await this._RoleIdsAsync(tenantId, target.UserId)).Should().BeEquivalentTo([kept, added]);
		(await this._AuditedAsync(RoleAuditActions.Tenant.Role.User.Assigned, startedAt, actor)).Should().BeEquivalentTo([added]);
		(await this._AuditedAsync(RoleAuditActions.Tenant.Role.User.Unassigned, startedAt, actor)).Should().BeEquivalentTo([dropped]);
	}

	[Fact]
	public async Task ItShouldAnswerSuccessWithoutAuditWhenTheSetIsUnchanged() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var role = await this._SeedRoleAsync(tenantId);
		var target = await this._SeedMemberAsync(tenantId);
		await this._AssignAsync(tenantId, target.UserId, role);
		var startedAt = DateTime.UtcNow.AddSeconds(-1);

		using var response = await this._PutAsync(actor, tenantId, target.UserId, [role, role]);

		response.StatusCode.Should().Be(HttpStatusCode.NoContent);
		(await this._RoleIdsAsync(tenantId, target.UserId)).Should().BeEquivalentTo([role]);
		(await this._AuditedAsync(RoleAuditActions.Tenant.Role.User.Assigned, startedAt, actor)).Should().BeEmpty();
		(await this._AuditedAsync(RoleAuditActions.Tenant.Role.User.Unassigned, startedAt, actor)).Should().BeEmpty();
	}

	[Fact]
	public async Task ItShouldRefuseAChangeMadeOnRolesThatChangedMeanwhileAndChangeNothing() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var (seen, droppedByAnother, added) = (await this._SeedRoleAsync(tenantId), await this._SeedRoleAsync(tenantId), await this._SeedRoleAsync(tenantId));
		var target = await this._SeedMemberAsync(tenantId);
		await this._AssignAsync(tenantId, target.UserId, seen);

		// The drawer opened on {seen, droppedByAnother}; another admin removed the second one.
		using var stale = await this._PutAsync(actor, tenantId, target.UserId, [seen, added], [seen, droppedByAnother]);
		var afterRefusal = await this._RoleIdsAsync(tenantId, target.UserId);
		using var fresh = await this._PutAsync(actor, tenantId, target.UserId, [seen, added], [seen]);

		stale.StatusCode.Should().Be(HttpStatusCode.Conflict);
		await stale.ShouldBeProblemAsync(ResponseKeys.MemberRolesChanged.Value);
		afterRefusal.Should().BeEquivalentTo([seen]);
		fresh.StatusCode.Should().Be(HttpStatusCode.NoContent);
		(await this._RoleIdsAsync(tenantId, target.UserId)).Should().BeEquivalentTo([seen, added]);
	}

	[Fact]
	public async Task ItShouldRefuseAMalformedExpectedRoleList() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var role = await this._SeedRoleAsync(tenantId);
		var target = await this._SeedMemberAsync(tenantId);

		using var response = await this._PutRawAsync(actor, tenantId, target.UserId.ToString(), $"{{\"roleIds\":[\"{role}\"],\"expectedRoleIds\":\"nope\"}}");

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		(await this._RoleIdsAsync(tenantId, target.UserId)).Should().BeEmpty();
	}

	[Theory]
	[InlineData("{\"roleIds\":[]}")]
	[InlineData("{}")]
	[InlineData("{\"roleIds\":\"nope\"}")]
	[InlineData("{\"roleIds\":[\"not-a-guid\"]}")]
	public async Task ItShouldRefuseAnEmptyMissingOrMalformedRoleList(string json) {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var role = await this._SeedRoleAsync(tenantId);
		var target = await this._SeedMemberAsync(tenantId);
		await this._AssignAsync(tenantId, target.UserId, role);

		using var response = await this._PutRawAsync(actor, tenantId, target.UserId.ToString(), json);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		(await this._RoleIdsAsync(tenantId, target.UserId)).Should().BeEquivalentTo([role]);
	}

	[Fact]
	public async Task ItShouldRefuseAnUnknownOrForeignRoleAndChangeNothing() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var own = await this._SeedRoleAsync(tenantId);
		var old = await this._SeedRoleAsync(tenantId);
		var foreign = await this._SeedRoleAsync(await this._SeedTenantAsync());
		var target = await this._SeedMemberAsync(tenantId);
		await this._AssignAsync(tenantId, target.UserId, old);

		foreach (var bad in new[] { foreign, Guid.NewGuid() }) {
			using var response = await this._PutAsync(actor, tenantId, target.UserId, [own, bad]);

			response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
			await response.ShouldBeValidationProblemAsync(ResponseKeys.MemberRolesGone.Value);
			(await this._RoleIdsAsync(tenantId, target.UserId)).Should().BeEquivalentTo([old]);
		}
	}

	[Fact]
	public async Task ItShouldRefuseMoreRolesThanTheMaximum() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var target = await this._SeedMemberAsync(tenantId);
		var tooMany = Enumerable.Range(0, AppEnvironment.Instance.MAX_ROLES_PER_USER + 1)
			.Select(_ => Guid.NewGuid())
			.ToArray();

		using var response = await this._PutAsync(actor, tenantId, target.UserId, tooMany);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		await response.ShouldBeValidationProblemAsync(ResponseKeys.MemberRolesLimit.Value);
	}

	// The sentence is "at most {{maxRolesPerUser}} roles": without the number the user reads the placeholder.
	[Fact]
	public async Task ItShouldCarryTheRolesLimitNumberInTheRefusal() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var target = await this._SeedMemberAsync(tenantId);
		var tooMany = Enumerable.Range(0, AppEnvironment.Instance.MAX_ROLES_PER_USER + 1).Select(_ => Guid.NewGuid()).ToArray();

		using var response = await this._PutAsync(actor, tenantId, target.UserId, tooMany);

		var problem = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>();
		Assert.NotNull(problem);
		Convert.ToString(problem.Extensions["maxRolesPerUser"], CultureInfo.InvariantCulture).Should().Be(AppEnvironment.Instance.MAX_ROLES_PER_USER.ToString(CultureInfo.InvariantCulture));
	}

	[Fact]
	public async Task ItShouldRefuseARequestWithoutExpectedRoleIds() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var role = await this._SeedRoleAsync(tenantId);
		var target = await this._SeedMemberAsync(tenantId);

		using var response = await this._PutRawAsync(actor, tenantId, target.UserId.ToString(), $"{{\"roleIds\":[\"{role}\"]}}");

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		await response.ShouldHaveValidationErrorAsync("ExpectedRoleIds");
		(await this._RoleIdsAsync(tenantId, target.UserId)).Should().BeEmpty();
	}

	// The order and the duplicates of both lists carry no meaning: the same sets compare equal.
	[Fact]
	public async Task ItShouldCompareTheExpectedRolesAsASetWhateverTheirOrderOrDuplicates() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var (first, second, added) = (await this._SeedRoleAsync(tenantId), await this._SeedRoleAsync(tenantId), await this._SeedRoleAsync(tenantId));
		var target = await this._SeedMemberAsync(tenantId);
		await this._AssignAsync(tenantId, target.UserId, first, second);

		using var response = await this._PutAsync(actor, tenantId, target.UserId, [added, second, first, added], [second, first, second]);

		response.StatusCode.Should().Be(HttpStatusCode.NoContent);
		(await this._RoleIdsAsync(tenantId, target.UserId)).Should().BeEquivalentTo([first, second, added]);
	}

	// A role the editor opened with was deleted meanwhile: a stale view (409), not "role gone"
	// (422), whose advice (remove it, save again) would fail on the next save.
	[Fact]
	public async Task ItShouldAnswerRolesChangedWhenARoleTheEditorOpenedWithWasDeleted() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var (kept, deleted, added) = (await this._SeedRoleAsync(tenantId), await this._SeedRoleAsync(tenantId), await this._SeedRoleAsync(tenantId));
		var target = await this._SeedMemberAsync(tenantId);
		await this._AssignAsync(tenantId, target.UserId, kept, deleted);
		await this._DeleteRoleAsync(deleted);

		using var stale = await this._PutAsync(actor, tenantId, target.UserId, [kept, deleted, added], [kept, deleted]);
		using var picked = await this._PutAsync(actor, tenantId, target.UserId, [kept, deleted, added], [kept]);

		stale.StatusCode.Should().Be(HttpStatusCode.Conflict);
		await stale.ShouldBeProblemAsync(ResponseKeys.MemberRolesChanged.Value);
		picked.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		await picked.ShouldBeValidationProblemAsync(ResponseKeys.MemberRolesGone.Value);
	}

	// Two admins save from the same opened view at the same time, both parked on the tenant row:
	// the comparison happens under that lock, so the second sees the first's commit and is refused.
	[Fact]
	public async Task ItShouldRefuseTheSecondOfTwoConcurrentSavesMadeFromTheSameOpenedRoles() {
		var tenantId = await this._SeedTenantAsync();
		var admins = new[] { await this._SeedMemberAsync(tenantId, fullAccess: true), await this._SeedMemberAsync(tenantId, fullAccess: true) };
		var (seen, fromFirst, fromSecond) = (await this._SeedRoleAsync(tenantId), await this._SeedRoleAsync(tenantId), await this._SeedRoleAsync(tenantId));
		var target = await this._SeedMemberAsync(tenantId);
		await this._AssignAsync(tenantId, target.UserId, seen);

		await using var barrierScope = this._Fixture.Factory.Services.CreateAsyncScope();
		var barrierDb = barrierScope.ServiceProvider.GetRequiredService<AppDbContext>();
		await using var barrierTx = await barrierDb.Database.BeginTransactionAsync();
		_ = await barrierDb.Database.ExecuteSqlAsync($"SELECT 1 FROM tenants WHERE id = {tenantId} FOR UPDATE");
		var barrierPid = await PostgresLockBarrier.GetBackendPidAsync(barrierDb);

		// One admin per save: the same admin would park on his own users row (step 1), not on the tenant row.
		var tasks = new[] { (fromFirst, admins[0]), (fromSecond, admins[1]) }.Select(save => Task.Run(async () => {
			var (picked, admin) = save;
			await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
			return await scope.ServiceProvider.GetRequiredService<ITenantUserMembershipService>()
				.ReplaceTenantUserRolesAsync(
					new ReplaceTenantUserRolesArgs(new TenantMemberActionArgs(tenantId, target.UserId, RoleAssignmentActor.InTenant(admin.UserId, tenantId)), [seen, picked], [seen])
				);
		})).ToArray();

		await PostgresLockBarrier.WaitUntilBlockedAsync(this._Fixture.Factory.Services, 2, barrierPid);
		await barrierTx.RollbackAsync();
		var results = await Task.WhenAll(tasks);

		results.Count(r => r is ReplaceTenantUserRolesResult.Success).Should().Be(1);
		results.Count(r => r is ReplaceTenantUserRolesResult.RolesChangedMeanwhile).Should().Be(1);
		var winner = results[0] is ReplaceTenantUserRolesResult.Success ? fromFirst : fromSecond;
		(await this._RoleIdsAsync(tenantId, target.UserId)).Should().BeEquivalentTo([seen, winner]);
	}

	[Fact]
	public async Task ItShouldAnswerNotFoundForAMemberOfAnotherTenantAndBadRequestForABadId() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var role = await this._SeedRoleAsync(tenantId);
		var outsider = await this._SeedMemberAsync(await this._SeedTenantAsync());

		using var notFound = await this._PutAsync(actor, tenantId, outsider.UserId, [role]);
		using var badId = await this._PutRawAsync(actor, tenantId, "nope", $"{{\"roleIds\":[\"{role}\"],\"expectedRoleIds\":[]}}");

		notFound.StatusCode.Should().Be(HttpStatusCode.NotFound);
		badId.StatusCode.Should().Be(HttpStatusCode.BadRequest);
	}

	[Theory]
	[InlineData(0)]
	[InlineData(1)]
	public async Task ItShouldRefuseAMemberMissingOneOfTheTwoGates(int gateIndex) {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, [ReplaceTenantUserRolesForTenantSpec._GatePermissions[gateIndex]]);
		var role = await this._SeedRoleAsync(tenantId);
		var target = await this._SeedMemberAsync(tenantId);

		using var response = await this._PutAsync(actor, tenantId, target.UserId, [role]);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		(await this._RoleIdsAsync(tenantId, target.UserId)).Should().BeEmpty();
	}

	[Fact]
	public async Task ItShouldRefuseAForgedTenantHeaderPointingAtAnotherTenant() {
		var tenantId = await this._SeedTenantAsync();
		var otherTenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var role = await this._SeedRoleAsync(otherTenantId);
		var victim = await this._SeedMemberAsync(otherTenantId);

		using var response = await this._PutAsync(actor, otherTenantId, victim.UserId, [role]);

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		(await this._RoleIdsAsync(otherTenantId, victim.UserId)).Should().BeEmpty();
	}

	[Fact]
	public async Task ItShouldReturnUnauthorizedWhenAnonymous() {
		var tenantId = await this._SeedTenantAsync();

		using var response = await this._PutAsync(null, tenantId, Guid.NewGuid(), [Guid.NewGuid()]);

		response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
	}

	// "Billing" stands for any permission the actor does not hold (Sophie: manage + assign, no billing).
	[Fact]
	public async Task ItShouldRefuseGivingARoleWithAPermissionTheActorLacksToThemselvesOrAnother() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var target = await this._SeedMemberAsync(tenantId);
		var billing = await this._SeedRoleAsync(tenantId, AppPermissions.Tenant.Members.MANAGE.Key, AppPermissions.Tenant.Members.VIEW.Key);

		foreach (var userId in new[] { target.UserId, actor.UserId }) {
			var before = await this._RoleIdsAsync(tenantId, userId);

			using var response = await this._PutAsync(actor, tenantId, userId, [.. before, billing]);

			response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
			await response.ShouldBeProblemAsync(ResponseKeys.CannotGiveRoleWithUnheldPermissions.Value);
			(await this._RoleIdsAsync(tenantId, userId)).Should().BeEquivalentTo(before);
		}
	}

	[Fact]
	public async Task ItShouldLetAnActorGiveARoleWithinTheirOwnPermissions() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var target = await this._SeedMemberAsync(tenantId);
		var within = await this._SeedRoleAsync(tenantId, AppPermissions.Tenant.Members.MANAGE.Key);

		using var response = await this._PutAsync(actor, tenantId, target.UserId, [within]);

		response.StatusCode.Should().Be(HttpStatusCode.NoContent);
		(await this._RoleIdsAsync(tenantId, target.UserId)).Should().BeEquivalentTo([within]);
	}

	[Fact]
	public async Task ItShouldLetAnOwnerGiveARoleWithAnyPermission() {
		var tenantId = await this._SeedTenantAsync();
		var owner = await this._SeedMemberAsync(tenantId, fullAccess: true);
		var target = await this._SeedMemberAsync(tenantId);
		var billing = await this._SeedRoleAsync(tenantId, AppPermissions.Tenant.Members.VIEW.Key);

		using var response = await this._PutAsync(owner, tenantId, target.UserId, [billing]);

		response.StatusCode.Should().Be(HttpStatusCode.NoContent);
	}

	// Keeping is not giving: the target already holds the role the actor could not give.
	[Fact]
	public async Task ItShouldNotRecheckARoleTheTargetKeepsWhileAnotherRoleChanges() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var target = await this._SeedMemberAsync(tenantId);
		var billing = await this._SeedRoleAsync(tenantId, AppPermissions.Tenant.Members.VIEW.Key);
		var plain = await this._SeedRoleAsync(tenantId);
		await this._AssignAsync(tenantId, target.UserId, billing);

		using var response = await this._PutAsync(actor, tenantId, target.UserId, [billing, plain]);

		response.StatusCode.Should().Be(HttpStatusCode.NoContent);
		(await this._RoleIdsAsync(tenantId, target.UserId)).Should().BeEquivalentTo([billing, plain]);
	}

	[Fact]
	public async Task ItShouldRefuseAMemberWithoutFullAccessGrantingTheOwnerRoleToAnyoneIncludingThemselves() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var target = await this._SeedMemberAsync(tenantId);
		var ownerRole = await this._OwnerRoleAsync(tenantId);

		foreach (var userId in new[] { target.UserId, actor.UserId }) {
			using var response = await this._PutAsync(actor, tenantId, userId, [ownerRole]);

			response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
			await response.ShouldBeProblemAsync(ResponseKeys.MemberRolesOwnerReserved.Value);
			(await this._RoleIdsAsync(tenantId, userId)).Should().NotContain(ownerRole);
		}
	}

	[Fact]
	public async Task ItShouldRefuseAMemberWithoutFullAccessChangingAnyRoleOfAnOwner() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, ReplaceTenantUserRolesForTenantSpec._GatePermissions);
		var owner = await this._SeedMemberAsync(tenantId, fullAccess: true);
		_ = await this._SeedMemberAsync(tenantId, fullAccess: true);
		var ownerRole = await this._OwnerRoleAsync(tenantId);
		var other = await this._SeedRoleAsync(tenantId);

		// Dropping the Owner role, and adding a plain role next to it, are both "a role of an Owner".
		Guid[][] sets = [[other], [ownerRole, other]];
		foreach (var roleIds in sets) {
			using var response = await this._PutAsync(actor, tenantId, owner.UserId, roleIds);

			response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
			await response.ShouldBeProblemAsync(ResponseKeys.CannotActOnOwner.Value);
			(await this._RoleIdsAsync(tenantId, owner.UserId)).Should().BeEquivalentTo([ownerRole]);
		}
	}

	[Fact]
	public async Task ItShouldLetAnOwnerGrantTheOwnerRoleAndRemoveItFromAnotherOwner() {
		var tenantId = await this._SeedTenantAsync();
		var actor = await this._SeedMemberAsync(tenantId, fullAccess: true);
		var target = await this._SeedMemberAsync(tenantId);
		var ownerRole = await this._OwnerRoleAsync(tenantId);
		var plain = await this._SeedRoleAsync(tenantId);

		using var grant = await this._PutAsync(actor, tenantId, target.UserId, [ownerRole, plain]);
		(await this._RoleIdsAsync(tenantId, target.UserId)).Should().BeEquivalentTo([ownerRole, plain]);
		using var remove = await this._PutAsync(actor, tenantId, target.UserId, [plain]);

		grant.StatusCode.Should().Be(HttpStatusCode.NoContent);
		remove.StatusCode.Should().Be(HttpStatusCode.NoContent);
		(await this._RoleIdsAsync(tenantId, target.UserId)).Should().BeEquivalentTo([plain]);
	}

	[Fact]
	public async Task ItShouldRefuseDemotingTheLastOwnerAndLetAnOwnerDemoteThemselvesWhenAnotherRemains() {
		var tenantId = await this._SeedTenantAsync();
		var sole = await this._SeedMemberAsync(tenantId, fullAccess: true);
		var ownerRole = await this._OwnerRoleAsync(tenantId);
		var plain = await this._SeedRoleAsync(tenantId);

		using var refused = await this._PutAsync(sole, tenantId, sole.UserId, [plain]);
		refused.StatusCode.Should().Be(HttpStatusCode.Conflict);
		await refused.ShouldBeProblemAsync(ResponseKeys.CannotDemoteLastAdmin.Value);
		(await this._RoleIdsAsync(tenantId, sole.UserId)).Should().BeEquivalentTo([ownerRole]);

		_ = await this._SeedMemberAsync(tenantId, fullAccess: true);
		using var allowed = await this._PutAsync(sole, tenantId, sole.UserId, [plain]);
		allowed.StatusCode.Should().Be(HttpStatusCode.NoContent);
		(await this._RoleIdsAsync(tenantId, sole.UserId)).Should().BeEquivalentTo([plain]);
	}

	// Two owners each drop their own Owner role at the same time, parked behind the tenant row
	// lock: the second must see the first's commit and be refused, never leaving zero Owners.
	[Fact]
	public async Task ItShouldKeepOneOwnerWhenTwoOwnersDemoteThemselvesConcurrently() {
		var tenantId = await this._SeedTenantAsync();
		var first = await this._SeedMemberAsync(tenantId, fullAccess: true);
		var second = await this._SeedMemberAsync(tenantId, fullAccess: true);
		var plain = await this._SeedRoleAsync(tenantId);
		var ownerRole = await this._OwnerRoleAsync(tenantId);

		await using var barrierScope = this._Fixture.Factory.Services.CreateAsyncScope();
		var barrierDb = barrierScope.ServiceProvider.GetRequiredService<AppDbContext>();
		await using var barrierTx = await barrierDb.Database.BeginTransactionAsync();
		_ = await barrierDb.Database.ExecuteSqlAsync(
			$"SELECT 1 FROM tenants WHERE id = {tenantId} FOR UPDATE"
		);
		var barrierPid = await PostgresLockBarrier.GetBackendPidAsync(barrierDb);

		var tasks = new[] { first, second }.Select(member => Task.Run(async () => {
			await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
			return await scope.ServiceProvider
				.GetRequiredService<ITenantUserMembershipService>()
				.ReplaceTenantUserRolesAsync(
					new ReplaceTenantUserRolesArgs(new TenantMemberActionArgs(tenantId, member.UserId, RoleAssignmentActor.InTenant(member.UserId, tenantId)), [plain], [ownerRole])
				);
		})).ToArray();

		await PostgresLockBarrier.WaitUntilBlockedAsync(this._Fixture.Factory.Services, 2, barrierPid);
		await barrierTx.RollbackAsync();
		var results = await Task.WhenAll(tasks);

		results.Count(r => r is ReplaceTenantUserRolesResult.Success).Should().Be(1);
		results.Count(r => r is ReplaceTenantUserRolesResult.CannotRemoveLastAdmin).Should().Be(1);
		await using var db = this._Fixture.OpenDb();
		(await FullAccessRoleQueries.CountActiveTenantFullAccessAsync(db.Context, tenantId)).Should().Be(1);
	}

	// The actor's own users row is the first lock (identity mutex): while a global suspension or
	// profile update holds it, the role change must park BEFORE taking the tenant row, so the
	// two cannot wait on each other.
	[Fact]
	public async Task ItShouldTakeTheActorIdentityBeforeTheTenantRow() {
		var tenantId = await this._SeedTenantAsync();
		var owner = await this._SeedMemberAsync(tenantId, fullAccess: true);
		_ = await this._SeedMemberAsync(tenantId, fullAccess: true);
		var plain = await this._SeedRoleAsync(tenantId);
		var ownerRole = await this._OwnerRoleAsync(tenantId);

		await using var barrierScope = this._Fixture.Factory.Services.CreateAsyncScope();
		var barrierDb = barrierScope.ServiceProvider.GetRequiredService<AppDbContext>();
		await using var barrierTx = await barrierDb.Database.BeginTransactionAsync();
		_ = await barrierDb.Database.ExecuteSqlAsync($"SELECT 1 FROM users WHERE id = {owner.UserId} FOR UPDATE");
		var barrierPid = await PostgresLockBarrier.GetBackendPidAsync(barrierDb);

		var change = Task.Run(async () => {
			await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
			return await scope.ServiceProvider.GetRequiredService<ITenantUserMembershipService>()
				.ReplaceTenantUserRolesAsync(
					new ReplaceTenantUserRolesArgs(new TenantMemberActionArgs(tenantId, owner.UserId, RoleAssignmentActor.InTenant(owner.UserId, tenantId)), [plain], [ownerRole])
				);
		});
		await PostgresLockBarrier.WaitUntilBlockedAsync(this._Fixture.Factory.Services, 1, barrierPid);

		// A suspension holding users(owner) now wants the tenant row: it must still be free.
		var wantTenant = async () => await barrierDb.Database.ExecuteSqlAsync(
			$"SELECT 1 FROM tenants WHERE id = {tenantId} FOR UPDATE NOWAIT"
		);
		await wantTenant.Should().NotThrowAsync();
		await barrierTx.CommitAsync();

		(await change).Should().BeOfType<ReplaceTenantUserRolesResult.Success>();
	}

	// Staff unassign of the Owner role takes the tenant row before the role and account rows,
	// like this route does: parked on the tenant row it must hold neither of them.
	[Fact]
	public async Task ItShouldTakeTheTenantRowBeforeRoleAndAccountOnAStaffOwnerUnassign() {
		var tenantId = await this._SeedTenantAsync();
		_ = await this._SeedMemberAsync(tenantId, fullAccess: true);
		var demoted = await this._SeedMemberAsync(tenantId, fullAccess: true);
		var ownerRole = await this._OwnerRoleAsync(tenantId);
		var staffUserId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"replace-roles-staff-{Guid.NewGuid():N}@example.com"
		);
		await using var accountDb = this._Fixture.OpenDb();
		var accountId = await ReplaceTenantUserRolesForTenantSpec._AccountIdAsync(accountDb.Context, tenantId, demoted.UserId);

		await using var barrierScope = this._Fixture.Factory.Services.CreateAsyncScope();
		var barrierDb = barrierScope.ServiceProvider.GetRequiredService<AppDbContext>();
		await using var barrierTx = await barrierDb.Database.BeginTransactionAsync();
		_ = await barrierDb.Database.ExecuteSqlAsync($"SELECT 1 FROM tenants WHERE id = {tenantId} FOR UPDATE");
		var barrierPid = await PostgresLockBarrier.GetBackendPidAsync(barrierDb);

		var unassign = Task.Run(async () => {
			await using var scope = this._Fixture.Factory.Services.CreateAsyncScope();
			return await scope.ServiceProvider.GetRequiredService<ITenantRoleAsStaffService>()
				.SetTenantRoleUserAsync(new SetTenantRoleUserArgs(tenantId, ownerRole, accountId, IsAssigned: false, ActorUserId: staffUserId));
		});
		await PostgresLockBarrier.WaitUntilBlockedAsync(this._Fixture.Factory.Services, 1, barrierPid);

		var wantRole = async () => await barrierDb.Database.ExecuteSqlAsync(
			$"SELECT 1 FROM roles WHERE id = {ownerRole} FOR UPDATE NOWAIT"
		);
		await wantRole.Should().NotThrowAsync();
		var wantAccount = async () => await barrierDb.Database.ExecuteSqlAsync(
			$"SELECT 1 FROM user_accounts WHERE id = {accountId} FOR UPDATE NOWAIT"
		);
		await wantAccount.Should().NotThrowAsync();
		await barrierTx.CommitAsync();

		(await unassign).Should().BeOfType<SetTenantRoleUserResult.Success>();
	}

	private sealed record Member(Guid UserId, string Email, string Token);

	private static string _Url(string userId) {
		return PathUtils.Join(
			Routes.Tenant.Root,
			Routes.Users.ForTenant.Root,
			Routes.Users.ForTenant.Roles.Replace("{userId}", userId)
		);
	}

	// expectedRoleIds defaults to the member's live roles: what an editor opened just now would send.
	private async Task<HttpResponseMessage> _PutAsync(
		Member? member, Guid tenantId, Guid userId, Guid[] roleIds, Guid[]? expectedRoleIds = null
	) {
		expectedRoleIds ??= (await this._RoleIdsAsync(tenantId, userId)).ToArray();
		return await this._SendAsync(member, tenantId, userId.ToString(), JsonContent.Create(new { roleIds, expectedRoleIds }));
	}

	private Task<HttpResponseMessage> _PutRawAsync(Member? member, Guid tenantId, string userId, string json) {
		return this._SendAsync(
			member, tenantId, userId, new StringContent(json, System.Text.Encoding.UTF8, "application/json")
		);
	}

	private async Task<HttpResponseMessage> _SendAsync(Member? member, Guid tenantId, string userId, HttpContent content) {
		using var request = new HttpRequestMessage(HttpMethod.Put, ReplaceTenantUserRolesForTenantSpec._Url(userId)) {
			Content = content,
		};
		if (member is not null) {
			_ = request.WithSessionToken(member.Token);
		}
		_ = request.WithTenantId(tenantId);
		return await this._Http.SendAsync(request);
	}

	private Task<Guid> _SeedTenantAsync() {
		return TenantTestHelper.SeedTenantAsync(this._Fixture, $"Replace roles {Guid.NewGuid():N}");
	}

	private async Task<Member> _SeedMemberAsync(Guid tenantId, string[]? permissionKeys = null, bool fullAccess = false) {
		var email = await TenantMemberTestHelper.SeedMemberAsync(this._Fixture, tenantId, permissionKeys ?? []);
		await using var db = this._Fixture.OpenDb();
		var userId = await db.Context.User.Where(u => u.Email == email).Select(u => u.GetRequiredId()).SingleAsync();
		if (fullAccess) {
			var accountId = await ReplaceTenantUserRolesForTenantSpec._AccountIdAsync(db.Context, tenantId, userId);
			await FullAccessRoleTestHelper.MakeTenantFullAccessAsync(db.Context, tenantId, accountId);
		}
		return new Member(userId, email, await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword));
	}

	private async Task<Guid> _SeedRoleAsync(Guid tenantId, params string[] permissionKeys) {
		if (permissionKeys.Length > 0) {
			return await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(this._Fixture, tenantId, permissionKeys, "replace-roles");
		}
		await using var db = this._Fixture.OpenDb();
		var role = Role.CreateTenantRole(tenantId, $"replace-roles-{Guid.NewGuid():N}", "Spec role");
		await db.Context.Role.AddAsync(role);
		await db.Context.SaveChangesAsync();
		return role.GetRequiredId();
	}

	private async Task _DeleteRoleAsync(Guid roleId) {
		await using var db = this._Fixture.OpenDb();
		var role = await db.Context.Role.SingleAsync(r => r.Id == roleId);
		role.IsDeleted = true;
		await db.Context.SaveChangesAsync();
	}

	private async Task<Guid> _OwnerRoleAsync(Guid tenantId) {
		await using var db = this._Fixture.OpenDb();
		return await FullAccessRoleTestHelper.EnsureTenantRoleAsync(db.Context, tenantId);
	}

	private static Task<Guid> _AccountIdAsync(AppDbContext db, Guid tenantId, Guid userId) {
		return db.UserAccount
			.Where(a => a.UserId == userId && a.TenantId == tenantId)
			.Select(a => a.GetRequiredId())
			.SingleAsync();
	}

	private async Task _AssignAsync(Guid tenantId, Guid userId, params Guid[] roleIds) {
		await using var db = this._Fixture.OpenDb();
		var accountId = await ReplaceTenantUserRolesForTenantSpec._AccountIdAsync(db.Context, tenantId, userId);
		foreach (var roleId in roleIds) {
			await FullAccessRoleTestHelper.AssignAsync(db.Context, accountId, roleId);
		}
	}

	private async Task<List<Guid>> _RoleIdsAsync(Guid tenantId, Guid userId) {
		await using var db = this._Fixture.OpenDb();
		return await (
			from ua in db.Context.UserAccount
			join uap in db.Context.UserAccountRole on ua.Id equals uap.UserAccountId
			where ua.TenantId == tenantId && ua.UserId == userId
			select uap.RoleId
		).ToListAsync();
	}

	// Role ids named by the audit rows of one action written by the actor since startedAt.
	private async Task<List<Guid>> _AuditedAsync(string action, DateTime startedAt, Member actor) {
		await using var db = this._Fixture.OpenDb();
		return await db.Context.AuditLog
			.AsNoTracking()
			.Where(l => l.Action == action && l.UserId == actor.UserId && l.CreatedAt >= startedAt)
			.Select(l => l.TargetId ?? Guid.Empty)
			.ToListAsync();
	}
}
