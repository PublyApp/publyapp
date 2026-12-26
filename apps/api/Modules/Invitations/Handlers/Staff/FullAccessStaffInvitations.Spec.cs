using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.Invitations.Audit;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Permissions.Entities;
using PublyApp.Api.Modules.Roles.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Invitations.Handlers.Staff;

/// <summary>
/// An invitation link is a bearer credential: whoever accepts first owns the account with the
/// invited roles. So reading or resending the link of an invitation that carries the
/// full-access role needs the right to give that role, like creating it did.
/// </summary>
public sealed class FullAccessStaffInvitationsSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public FullAccessStaffInvitationsSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldRefuseTheLinkOfAFullAccessInvitationToALimitedActor() {
		var invitation = await this._SeedFullAccessInvitationAsync();
		var token = await this._SeedActorTokenAsync(AppPermissions.Staff.Invitations.GET_LINK_FOR_STAFF);

		using var response = await this._SendAsync(
			HttpMethod.Get, $"/staff/invitations/{invitation.Id}/link", token
		);

		await FullAccessStaffInvitationsSpec._AssertForbiddenAsync(response);
		(await this._CountLinkReadsAsync(invitation.Id)).Should().Be(0);
	}

	[Fact]
	public async Task ItShouldAuditEachReadOfAnInvitationLink() {
		var invitation = await this._SeedFullAccessInvitationAsync();
		var token = await this._AuthClient.LoginAsStaffAdminAsync();

		using var response = await this._SendAsync(
			HttpMethod.Get, $"/staff/invitations/{invitation.Id}/link", token
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		(await this._CountLinkReadsAsync(invitation.Id)).Should().Be(1);
	}

	[Fact]
	public async Task ItShouldLetALimitedActorReadTheLinkOfAnInvitationWithoutFullAccess() {
		var invitation = await InvitationTestHelper.SeedStaffInvitationAsync(
			this._Fixture, roleId: await this._SeedPlainRoleAsync()
		);
		var token = await this._SeedActorTokenAsync(AppPermissions.Staff.Invitations.GET_LINK_FOR_STAFF);

		using var response = await this._SendAsync(
			HttpMethod.Get, $"/staff/invitations/{invitation.Id}/link", token
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task ItShouldRefuseResendingAFullAccessInvitationToALimitedActor() {
		var invitation = await this._SeedFullAccessInvitationAsync();
		var token = await this._SeedActorTokenAsync(AppPermissions.Staff.Invitations.RESEND_FOR_STAFF);

		using var response = await this._SendAsync(
			HttpMethod.Post, $"/staff/invitations/{invitation.Id}/resend", token
		);

		await FullAccessStaffInvitationsSpec._AssertForbiddenAsync(response);
	}

	[Fact]
	public async Task ItShouldRefuseRevokingAFullAccessInvitationToALimitedActor() {
		var invitation = await this._SeedFullAccessInvitationAsync();
		var token = await this._SeedActorTokenAsync(AppPermissions.Staff.Invitations.REVOKE_FOR_STAFF);

		using var response = await this._SendAsync(
			HttpMethod.Delete, $"/staff/invitations/{invitation.Id}", token
		);

		await FullAccessStaffInvitationsSpec._AssertForbiddenAsync(response);
		(await this._ReadStatusAsync(invitation.Id)).Should().Be(InvitationStatus.Pending);
	}

	[Fact]
	public async Task ItShouldReportAFullAccessInvitationAsRefusedInABulkRevoke() {
		var invitation = await this._SeedFullAccessInvitationAsync();
		var token = await this._SeedActorTokenAsync(AppPermissions.Staff.Invitations.REVOKE_FOR_STAFF);

		using var response = await this._SendAsync(
			HttpMethod.Post, "/staff/invitations/bulk-revoke", token,
			new { invitationIds = new[] { invitation.Id } }
		);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
		var result = await response.Content.ReadFromJsonAsync<BulkResult>();
		Assert.NotNull(result);
		result.SucceededCount.Should().Be(0);
		result.FailedItems.Should().ContainSingle(item => item.InvitationId == invitation.Id);
		(await this._ReadStatusAsync(invitation.Id)).Should().Be(InvitationStatus.Pending);
	}

	private sealed record BulkItem(Guid InvitationId, string Reason);

	private sealed record BulkResult(int SucceededCount, List<BulkItem> FailedItems);

	private async Task<SeededStaffInvitation> _SeedFullAccessInvitationAsync() {
		await using var db = this._Fixture.OpenDb();
		var roleId = await FullAccessRoleTestHelper.EnsureStaffRoleAsync(db.Context);
		return await InvitationTestHelper.SeedStaffInvitationAsync(this._Fixture, roleId: roleId);
	}

	private async Task<Guid> _SeedPlainRoleAsync() {
		await using var db = this._Fixture.OpenDb();
		var role = Role.CreateStaffRole($"plain-{Guid.NewGuid():N}", "Test-only role");
		role.ValidateRoleType();
		_ = db.Context.Role.Add(role);
		_ = await db.Context.SaveChangesAsync();
		return role.GetRequiredId();
	}

	private async Task<string> _SeedActorTokenAsync(Permission permission) {
		var (token, _) = await StaffUserTestHelper.SeedStaffActorWithAsync(
			this._Fixture, this._AuthClient, permission
		);
		return token;
	}

	private async Task<HttpResponseMessage> _SendAsync(
		HttpMethod method,
		string url,
		string token,
		object? body = null
	) {
		using var request = new HttpRequestMessage(method, url).WithSessionToken(token);
		if (body is not null) {
			request.Content = JsonContent.Create(body);
		}

		return await this._Http.SendAsync(request);
	}

	private async Task<int> _CountLinkReadsAsync(Guid invitationId) {
		await using var db = this._Fixture.OpenDb();
		return await db.Context.AuditLog.CountAsync(log =>
			log.Action == InvitationAuditActions.Invitation.LinkRead && log.TargetId == invitationId
		);
	}

	private async Task<InvitationStatus> _ReadStatusAsync(Guid invitationId) {
		await using var db = this._Fixture.OpenDb();
		return await db.Context.Invitation
			.Where(inv => inv.Id == invitationId)
			.Select(inv => inv.Status)
			.FirstAsync();
	}

	private static async Task _AssertForbiddenAsync(HttpResponseMessage response) {
		response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		await response.ShouldBeProblemAsync(ResponseKeys.FullAccessAccountProtected);
	}
}
