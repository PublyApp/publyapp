using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Invitations.Audit;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Invitations.Jobs;

using Xunit;

namespace PublyApp.Api.Modules.Invitations.Handlers.Tenant;

// Every spec seeds its own tenant, so none of them touches the shared Acme/TechStart data.
public sealed class ResendInvitationForTenantSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public ResendInvitationForTenantSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldResendOneEmailAndAuditItWithTheTenantActor() {
		var tenantId = await this._SeedTenantAsync();
		var (token, userId) = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Invitations.RESEND.Key);
		var invitationId = await this._SeedInvitationAsync(tenantId);
		var startedAt = DateTime.UtcNow.AddSeconds(-1);

		using var response = await this._SendAsync(token, tenantId, invitationId.ToString());

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		await using var db = this._Fixture.OpenDb();
		var jobs = await db.Context.JobQueue.AsNoTracking()
			.Where(j => j.JobType == InvitationEmailJobs.TenantInvitationV1.JobType)
			.ToListAsync();
		jobs.Count(j => j.Payload.Contains(invitationId.ToString())).Should().Be(1);
		await this._AssertStillPendingAsync(invitationId);

		var audit = await AuditLogTestHelper.GetLatestForActionAsync(
			db.Context,
			InvitationAuditActions.Invitation.Resent,
			startedAt,
			userId
		);
		audit.TargetId.Should().Be(invitationId);
	}

	[Fact]
	public async Task ItShouldRefuseANonOwnerForAnInvitationThatGrantsFullAccess() {
		var tenantId = await this._SeedTenantAsync();
		var (token, _) = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Invitations.RESEND.Key);
		var invitationId = await this._SeedFullAccessInvitationAsync(tenantId);

		using var response = await this._SendAsync(token, tenantId, invitationId.ToString());

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		await response.ShouldBeProblemAsync(ResponseKeys.CannotActOnOwnerInvitation);
		await this._AssertStillPendingAsync(invitationId);
		await using var jobDb = this._Fixture.OpenDb();
		var jobs = await jobDb.Context.JobQueue.AsNoTracking()
			.Where(j => j.JobType == InvitationEmailJobs.TenantInvitationV1.JobType)
			.ToListAsync();
		jobs.Count(j => j.Payload.Contains(invitationId.ToString())).Should().Be(0);
	}

	[Fact]
	public async Task ItShouldLetAnOwnerActOnAnInvitationThatGrantsFullAccess() {
		var tenantId = await this._SeedTenantAsync();
		var (token, userId) = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Invitations.RESEND.Key);
		await TenantUserTestHelper.SetFullAccessAsync(this._Fixture, tenantId, userId, true);
		var invitationId = await this._SeedFullAccessInvitationAsync(tenantId);

		using var response = await this._SendAsync(token, tenantId, invitationId.ToString());

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		await using var db = this._Fixture.OpenDb();
		var jobs = await db.Context.JobQueue.AsNoTracking()
			.Where(j => j.JobType == InvitationEmailJobs.TenantInvitationV1.JobType)
			.ToListAsync();
		jobs.Count(j => j.Payload.Contains(invitationId.ToString())).Should().Be(1);
	}

	[Fact]
	public async Task ItShouldRefuseResendingAnInvitationWhoseRoleHoldsAPermissionTheActorLacks() {
		var tenantId = await this._SeedTenantAsync();
		var (token, _) = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Invitations.RESEND.Key);
		var heavy = await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(
			this._Fixture, tenantId, [AppPermissions.Tenant.Invitations.RESEND.Key, AppPermissions.Tenant.Members.VIEW.Key]
		);
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture, tenantId, roleIds: [heavy]);

		using var response = await this._SendAsync(token, tenantId, invitationId.ToString());

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		await response.ShouldBeProblemAsync(ResponseKeys.CannotGiveRoleWithUnheldPermissions);
		await using var db = this._Fixture.OpenDb();
		var jobs = await db.Context.JobQueue.AsNoTracking()
			.Where(j => j.JobType == InvitationEmailJobs.TenantInvitationV1.JobType)
			.ToListAsync();
		jobs.Count(j => j.Payload.Contains(invitationId.ToString())).Should().Be(0);
	}

	[Fact]
	public async Task ItShouldLetAnActorResendAnInvitationWhoseRoleIsWithinTheirPermissions() {
		var tenantId = await this._SeedTenantAsync();
		var (token, _) = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Invitations.RESEND.Key);
		var within = await RoleTestHelper.CreateTenantRoleWithPermissionsAsync(
			this._Fixture, tenantId, [AppPermissions.Tenant.Invitations.RESEND.Key]
		);
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture, tenantId, roleIds: [within]);

		using var response = await this._SendAsync(token, tenantId, invitationId.ToString());

		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	private async Task<Guid> _SeedFullAccessInvitationAsync(Guid tenantId) {
		await using var db = this._Fixture.OpenDb();
		var roleId = await FullAccessRoleTestHelper.EnsureTenantRoleAsync(db.Context, tenantId);
		return await InvitationTestHelper.SeedTenantInvitationForTenantAsync(
			this._Fixture, tenantId, roleIds: [roleId]
		);
	}

	[Fact]
	public async Task ItShouldRefuseAMemberWithoutThePermission() {
		var tenantId = await this._SeedTenantAsync();
		var (token, _) = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Members.VIEW.Key);
		var invitationId = await this._SeedInvitationAsync(tenantId);

		using var response = await this._SendAsync(token, tenantId, invitationId.ToString());

		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task ItShouldAnswerNotFoundForAnInvitationOfAnotherTenant() {
		var tenantId = await this._SeedTenantAsync();
		var otherTenantId = await this._SeedTenantAsync();
		var (token, _) = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Invitations.RESEND.Key);
		var foreignId = await this._SeedInvitationAsync(otherTenantId);

		using var response = await this._SendAsync(token, tenantId, foreignId.ToString());

		response.StatusCode.Should().Be(HttpStatusCode.NotFound);
		await response.ShouldBeProblemAsync(ResponseKeys.NotFound);
		await this._AssertStillPendingAsync(foreignId);
	}

	[Fact]
	public async Task ItShouldAnswerNotFoundForAnUnknownId() {
		var tenantId = await this._SeedTenantAsync();
		var (token, _) = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Invitations.RESEND.Key);

		using var response = await this._SendAsync(token, tenantId, Guid.NewGuid().ToString());

		response.StatusCode.Should().Be(HttpStatusCode.NotFound);
	}

	[Fact]
	public async Task ItShouldAnswerBadRequestForAMalformedId() {
		var tenantId = await this._SeedTenantAsync();
		var (token, _) = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Invitations.RESEND.Key);

		using var response = await this._SendAsync(token, tenantId, "not-a-guid");

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
		await response.ShouldBeProblemAsync(ResponseKeys.MalformedId);
	}

	[Theory]
	[InlineData(InvitationStatus.Accepted, false, "invitation-token-already-accepted")]
	[InlineData(InvitationStatus.Revoked, false, "invitation-token-revoked")]
	[InlineData(InvitationStatus.Pending, true, "invitation-token-expired")]
	public async Task ItShouldAnswerConflictWhenTheInvitationIsNoLongerPending(
		InvitationStatus status,
		bool expired,
		string key
	) {
		var tenantId = await this._SeedTenantAsync();
		var (token, _) = await this._SeedMemberAsync(tenantId, AppPermissions.Tenant.Invitations.RESEND.Key);
		var invitationId = await InvitationTestHelper.SeedTenantInvitationForTenantAsync(
			this._Fixture,
			tenantId,
			expiresAt: expired ? DateTime.UtcNow.AddDays(-1) : null,
			status: status
		);

		using var response = await this._SendAsync(token, tenantId, invitationId.ToString());

		response.StatusCode.Should().Be(HttpStatusCode.Conflict);
		await response.ShouldBeProblemAsync(key);
		await using var db = this._Fixture.OpenDb();
		var jobs = await db.Context.JobQueue.AsNoTracking()
			.Where(j => j.JobType == InvitationEmailJobs.TenantInvitationV1.JobType)
			.ToListAsync();
		jobs.Count(j => j.Payload.Contains(invitationId.ToString())).Should().Be(0);
	}

	[Fact]
	public async Task ItShouldAnswerUnauthorizedWhenAnonymous() {
		var tenantId = await this._SeedTenantAsync();

		using var response = await this._SendAsync(null, tenantId, Guid.NewGuid().ToString());

		response.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
	}

	private static string _Url(string invitationId) {
		return PathUtils.Join(
			Routes.Tenant.Root,
			Routes.Invitations.ForTenant.Root,
			Routes.Invitations.ForTenant.ResendById.Replace("{invitationId}", invitationId)
		);
	}

	private async Task<HttpResponseMessage> _SendAsync(string? token, Guid tenantId, string invitationId) {
		using var request = new HttpRequestMessage(HttpMethod.Post, ResendInvitationForTenantSpec._Url(invitationId));
		if (token is not null) {
			_ = request.WithSessionToken(token);
		}
		_ = request.WithTenantId(tenantId);
		return await this._Http.SendAsync(request);
	}

	private Task<Guid> _SeedTenantAsync() {
		return TenantTestHelper.SeedTenantAsync(this._Fixture, $"Invitation action {Guid.NewGuid():N}");
	}

	private Task<Guid> _SeedInvitationAsync(Guid tenantId) {
		return InvitationTestHelper.SeedTenantInvitationForTenantAsync(this._Fixture, tenantId);
	}

	private async Task<(string Token, Guid UserId)> _SeedMemberAsync(Guid tenantId, string permissionKey) {
		var email = await TenantMemberTestHelper.SeedMemberAsync(this._Fixture, tenantId, [permissionKey]);
		await using var db = this._Fixture.OpenDb();
		var userId = await db.Context.User.Where(u => u.Email == email).Select(u => u.GetRequiredId()).SingleAsync();
		return (await this._AuthClient.LoginAsync(email, TestConstants.SeedPassword), userId);
	}

	private async Task _AssertStillPendingAsync(Guid invitationId) {
		await using var db = this._Fixture.OpenDb();
		var invitation = await db.Context.Invitation.AsNoTracking().SingleAsync(i => i.Id == invitationId);
		invitation.Status.Should().Be(InvitationStatus.Pending);
	}
}
