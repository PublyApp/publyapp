using System.Data.Common;
using System.Net;
using System.Text.Json;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Users.Entities;
using PublyApp.Api.Modules.Users.Services;

using Xunit;

namespace PublyApp.Api.Modules.Users.Handlers.Staff;

/// <summary>
/// The staff views of an organisation's members and of a person's organisations say, per
/// member, whether the caller may act on them (<c>canBeChanged</c>): the owner rule, asked once
/// for the whole page. Every answer is compared with what the real action then does.
/// </summary>
public sealed class TenantMemberCanBeChangedSpec : IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public TenantMemberCanBeChangedSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	public enum Act {
		Remove,
		BulkRemove,
		Suspend,
		Reactivate,
		UnlinkCompanies,
		SuspendCompanies,
		ReactivateCompanies,
	}

	public enum Viewer {
		WithoutFullAccess,
		WithFullAccess,
	}

	public static TheoryData<Act, bool, Viewer> Cases {
		get {
			var data = new TheoryData<Act, bool, Viewer>();
			foreach (var act in Enum.GetValues<Act>()) {
				foreach (var owner in new[] { false, true }) {
					foreach (var viewer in Enum.GetValues<Viewer>()) {
						data.Add(act, owner, viewer);
					}
				}
			}

			return data;
		}
	}

	[Theory]
	[MemberData(nameof(TenantMemberCanBeChangedSpec.Cases))]
	public async Task ItShouldAnswerLikeTheActionDoes(Act act, bool owner, Viewer viewer) {
		var tenantId = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"Member rights {Guid.NewGuid():N}");
		var needsSuspended = act is Act.Reactivate or Act.ReactivateCompanies;
		var userId = await this._SeedMemberAsync(tenantId, owner, needsSuspended);
		var token = viewer == Viewer.WithFullAccess
			? await this._AuthClient.LoginAsStaffAdminAsync()
			: (await StaffUserTestHelper.SeedStaffActorWithAsync(
				this._Fixture,
				this._AuthClient,
				AppPermissions.Staff.Users.LIST_FOR_TENANT,
				AppPermissions.Staff.Users.GET_FOR_TENANT,
				AppPermissions.Staff.Users.UPDATE_FOR_TENANT,
				AppPermissions.Staff.Users.DELETE_FOR_TENANT
			)).Token;

		var inList = await this._ListAnswerAsync(token, tenantId, userId);
		var inDetails = await this._DetailsAnswerAsync(token, tenantId, userId);
		var inCompanies = await this._CompaniesAnswerAsync(token, tenantId, userId);
		inDetails.Should().Be(inList);
		inCompanies.Should().Be(inList);
		inList.Should().Be(!owner || viewer == Viewer.WithFullAccess);

		using var response = await this._SendAsync(act, token, tenantId, userId);

		(await TenantMemberCanBeChangedSpec._ActionWentThroughAsync(response)).Should().Be(inList);
	}

	[Fact]
	public async Task ItShouldNotAskTheDatabaseMoreOftenForMoreMembersOnThePage() {
		var tenantId = await TenantTestHelper.SeedTenantAsync(this._Fixture, $"Member rights {Guid.NewGuid():N}");
		var actor = RoleAssignmentActor.Staff(await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture, $"viewer-{Guid.NewGuid():N}@example.com"
		));
		var few = await this._SeedPageAsync(tenantId, 3);
		var many = await this._SeedPageAsync(tenantId, 30);

		var fewQueries = await this._CountQueriesAsync(actor, few);
		var manyQueries = await this._CountQueriesAsync(actor, many);

		manyQueries.Should().Be(fewQueries, "one call serves the whole page");
		manyQueries.Should().BeLessThanOrEqualTo(3);
	}

	private async Task<List<(Guid TenantId, Guid UserId)>> _SeedPageAsync(Guid tenantId, int count) {
		var members = new List<(Guid, Guid)>();
		for (var i = 0; i < count; i += 1) {
			members.Add((tenantId, await this._SeedMemberAsync(tenantId, owner: i % 2 == 0, suspended: false)));
		}

		return members;
	}

	private async Task<int> _CountQueriesAsync(RoleAssignmentActor actor, IReadOnlyCollection<(Guid TenantId, Guid UserId)> members) {
		var counter = new CommandCounter();
		await using var db = new AppDbContext(
			new DbContextOptionsBuilder<AppDbContext>()
				.UseNpgsql(await SpecDbHelper.GetConnectionStringAsync(this._Fixture))
				.AddInterceptors(counter)
				.Options
		);

		_ = await new TenantMemberViewerRights(db).FindRefusedAsync(actor, members);

		return counter.Count;
	}

	private async Task<bool> _ListAnswerAsync(string token, Guid tenantId, Guid userId) {
		using var request = new HttpRequestMessage(HttpMethod.Get, $"/staff/tenants/{tenantId}/users?limit=100")
			.WithSessionToken(token);
		using var response = await this._Http.SendAsync(request);
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
		var page = await response.Content.ReadFromJsonAsync<ListPage>();
		Assert.NotNull(page);
		return page.Data.Single(item => item.Id == userId).CanBeChanged.GetValueOrDefault();
	}

	private async Task<bool> _DetailsAnswerAsync(string token, Guid tenantId, Guid userId) {
		using var request = new HttpRequestMessage(HttpMethod.Get, $"/staff/tenants/{tenantId}/users/{userId}")
			.WithSessionToken(token);
		using var response = await this._Http.SendAsync(request);
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
		var item = await response.Content.ReadFromJsonAsync<Item>();
		Assert.NotNull(item);
		return item.CanBeChanged.GetValueOrDefault();
	}

	private async Task<bool> _CompaniesAnswerAsync(string token, Guid tenantId, Guid userId) {
		using var request = new HttpRequestMessage(HttpMethod.Get, $"/staff/tenant-users/{userId}/companies?limit=100")
			.WithSessionToken(token);
		using var response = await this._Http.SendAsync(request);
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}");
		var page = await response.Content.ReadFromJsonAsync<CompaniesPage>();
		Assert.NotNull(page);
		return page.Data.Single(item => item.TenantId == tenantId).CanBeChanged.GetValueOrDefault();
	}

	private static async Task<bool> _ActionWentThroughAsync(HttpResponseMessage response) {
		if (response.StatusCode == HttpStatusCode.Forbidden) {
			return false;
		}

		var text = await response.Content.ReadAsStringAsync();
		response.IsSuccessStatusCode.Should().BeTrue($"got {(int)response.StatusCode}: {text}");
		if (!text.Contains("failedCount", StringComparison.Ordinal)) {
			return true;
		}

		using var body = JsonDocument.Parse(text);
		return body.RootElement.GetProperty("failedCount").GetInt32() == 0;
	}

	private async Task<HttpResponseMessage> _SendAsync(Act act, string token, Guid tenantId, Guid userId) {
		var (method, path, body) = act switch {
			Act.Remove => (HttpMethod.Delete, $"/staff/tenants/{tenantId}/users/{userId}", (object?)null),
			Act.BulkRemove => (HttpMethod.Post, $"/staff/tenants/{tenantId}/users/bulk-remove", new { userIds = new[] { userId } }),
			Act.Suspend => (HttpMethod.Post, $"/staff/tenants/{tenantId}/users/{userId}/suspend", null),
			Act.Reactivate => (HttpMethod.Post, $"/staff/tenants/{tenantId}/users/{userId}/reactivate", null),
			Act.UnlinkCompanies => (HttpMethod.Post, $"/staff/tenant-users/{userId}/companies/bulk-remove", new { tenantIds = new[] { tenantId } }),
			Act.SuspendCompanies => (HttpMethod.Post, $"/staff/tenant-users/{userId}/companies/bulk-suspend", new { tenantIds = new[] { tenantId } }),
			Act.ReactivateCompanies => (HttpMethod.Post, $"/staff/tenant-users/{userId}/companies/bulk-reactivate", new { tenantIds = new[] { tenantId } }),
			_ => throw new ArgumentOutOfRangeException(nameof(act), act, null),
		};
		using var request = new HttpRequestMessage(method, path).WithSessionToken(token);
		if (body is not null) {
			request.Content = JsonContent.Create(body);
		}

		return await this._Http.SendAsync(request);
	}

	// A second owner is seeded with an owner target, so the last-owner rule never decides the answer.
	private async Task<Guid> _SeedMemberAsync(Guid tenantId, bool owner, bool suspended) {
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
		account.Status = suspended ? AccountStatus.Suspended : AccountStatus.Active;
		_ = db.Context.UserAccount.Add(account);
		_ = await db.Context.SaveChangesAsync();
		if (owner) {
			var roleId = await FullAccessRoleTestHelper.EnsureTenantRoleAsync(db.Context, tenantId);
			await FullAccessRoleTestHelper.AssignAsync(db.Context, account.GetRequiredId(), roleId);
			var second = new User {
				Email = $"second-{Guid.NewGuid():N}@example.com",
				Password = "hash",
				FirstName = "Second",
				LastName = "Owner",
				Status = UserStatus.Active,
				IsVerified = true,
			};
			_ = db.Context.User.Add(second);
			_ = await db.Context.SaveChangesAsync();
			var secondAccount = UserAccount.CreateTenantAccount(second.GetRequiredId(), tenantId);
			secondAccount.ValidateAccountType();
			_ = db.Context.UserAccount.Add(secondAccount);
			_ = await db.Context.SaveChangesAsync();
			await FullAccessRoleTestHelper.AssignAsync(db.Context, secondAccount.GetRequiredId(), roleId);
		}

		if (suspended) {
			user.Status = UserStatus.Suspended;
			_ = await db.Context.SaveChangesAsync();
		}

		return user.GetRequiredId();
	}

	private sealed record Item(Guid Id, bool? CanBeChanged);

	private sealed record ListPage(List<Item> Data);

	private sealed record CompanyItem(Guid TenantId, bool? CanBeChanged);

	private sealed record CompaniesPage(List<CompanyItem> Data);

	private sealed class CommandCounter : DbCommandInterceptor {
		private int _Count;

		public int Count {
			get { return this._Count; }
		}

		public override ValueTask<InterceptionResult<DbDataReader>> ReaderExecutingAsync(
			DbCommand command,
			CommandEventData eventData,
			InterceptionResult<DbDataReader> result,
			CancellationToken cancellationToken = default
		) {
			_ = Interlocked.Increment(ref this._Count);
			return new ValueTask<InterceptionResult<DbDataReader>>(result);
		}
	}
}
