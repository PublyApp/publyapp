using System.Net;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;

using Xunit;

namespace PublyApp.Api.Modules.SocialAccounts.Handlers.Tenant;

/// <summary>
/// Behaviour-pinning specs for the shared cursor-pagination contract of
/// <c>SocialAccountService.FindForTenantAsync</c> (#220 refactor safety net):
/// a cursor pointing at a missing account stays a transparent 400, and a full
/// multi-page walk sees every row exactly once (the contract that matters for
/// a keyset cursor).
/// </summary>
public sealed class FindSocialAccountsCursorBehaviorSpec
	: IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public FindSocialAccountsCursorBehaviorSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task ItShouldWalkEveryCreatedAtPageWithoutOverlapOrGap() {
		var (tenantId, token) = await this._LoginAsAcmeAdminAsync();

		// 3 accounts with distinct, deliberately NOT insertion-ordered
		// CreatedAt (anti-correlated with insertion). The walk must visit each
		// once in ascending CreatedAt order, not insertion order, so a
		// keySelector swap to UpdatedAt (stamped at insertion) turns this RED.
		var baseDate = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
		var seededIds = new List<Guid>();
		var seededOrder = new List<DateTime>();
		for (var i = 0; i < 3; i++) {
			// Two rows share the same CreatedAt (i=0 and i=2), one has a
			// different value (i=1). The tiebreaker (Id ascending) must
			// determine the order of the two equal-key rows.
			var id = await this._ConnectAsync(
				tenantId,
				token,
				$"sa-walk-{i}-{Guid.NewGuid():N}"
			);
			var createdAt = i == 1 ? baseDate.AddDays(1) : baseDate;
			await this._SetCreatedAtAsync(id, createdAt);
			seededIds.Add(id);
			seededOrder.Add(createdAt);
		}

		// Swap the IDs of the two equal-key rows (i=0 and i=2) so the row
		// inserted at i=2 has the smaller Id. Without this, UUID v7 IDs are
		// insertion-ordered, so stable OrderBy(CreatedAt) already matches
		// ThenBy(Id) and removing the production tiebreaker leaves the test
		// green. After the swap, the tiebreaker is actually exercised.
		await this._SwapSocialAccountIdsAsync(seededIds[0], seededIds[2]);
		(seededIds[0], seededIds[2]) = (seededIds[2], seededIds[0]);

		var items = await CursorWalkAssertions.WalkAllPagesAsync<
			FindSocialAccountsForTenantResponse,
			SocialAccountItem
		>(
			this._Http,
			cursor => new HttpRequestMessage(
				HttpMethod.Get,
				CursorWalkAssertions.AppendCursor(
					"/social-accounts/?limit=1&sort_id=created_at&sort_order=asc",
					cursor
				)
			)
				.WithSessionToken(token)
				.WithTenantId(tenantId),
			page => page.Data,
			page => page.NextCursor
		);

		// The walk covers exactly our rows, each once, in order.
		var createdAtById = seededIds
			.Zip(seededOrder, (id, c) => (id, c))
			.ToDictionary(x => x.id, x => x.c);
		var visitedOrder = CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			items.Select(a => a.Id),
			seededIds,
			seededIds.OrderBy(id => createdAtById[id]).ThenBy(id => id).ToList()
		);

		// Assert the OBSERVED CreatedAt order from the DB: ascending and equal
		// to the seeded-but-sorted order, NOT the insertion order. The item
		// does not expose CreatedAt, so resolve it by Id on SocialAccount.
		List<DateTime> observedOrder;
		{
			await using var dbContext = this._Fixture.OpenDb();
			observedOrder = await dbContext.Context.SocialAccount
				.Where(a => a.Id.HasValue && visitedOrder.Contains(a.Id.Value))
				.OrderBy(a => a.Id.HasValue ? visitedOrder.IndexOf(a.Id.Value) : -1)
				.Select(a => a.CreatedAt)
				.ToListAsync();
		}
		observedOrder.Should().Equal(seededOrder.OrderBy(x => x).ToList());
		observedOrder.Should().NotEqual(seededOrder);
	}

	[Fact]
	public async Task ItShouldWalkEveryUpdatedAtPageWithoutOverlapOrGap() {
		var (tenantId, token) = await this._LoginAsAcmeAdminAsync();

		// The audit interceptor stamps UpdatedAt = now on every Modified save, so the
		// only way to control it is a direct UPDATE that bypasses the interceptor.
		// 3 accounts with UpdatedAt deliberately NOT correlated with insertion order,
		// so a keySelector swap to CreatedAt (stamped at insertion) turns this RED.
		var baseDate = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc);
		var seededIds = new List<Guid>();
		var seededOrder = new List<DateTime>();
		for (var i = 0; i < 3; i++) {
			// Two rows share the same UpdatedAt (i=0 and i=2), one has a
			// different value (i=1). The tiebreaker (Id ascending) must
			// determine the order of the two equal-key rows.
			var id = await this._ConnectAsync(
				tenantId,
				token,
				$"sa-walk-up-{i}-{Guid.NewGuid():N}"
			);
			var updatedAt = i == 1 ? baseDate.AddDays(1) : baseDate;
			await this._SetUpdatedAtAsync(id, updatedAt);
			seededIds.Add(id);
			seededOrder.Add(updatedAt);
		}


		// Swap the IDs of the two equal-key rows (i=0 and i=2) so the row
		// inserted at i=2 has the smaller Id. Without this, UUID v7 IDs are
		// insertion-ordered, so stable OrderBy(UpdatedAt) already matches
		// ThenBy(Id) and removing the production tiebreaker leaves the test
		// green. After the swap, the tiebreaker is actually exercised.
		await this._SwapSocialAccountIdsAsync(seededIds[0], seededIds[2]);
		(seededIds[0], seededIds[2]) = (seededIds[2], seededIds[0]);
		var items = await CursorWalkAssertions.WalkAllPagesAsync<
			FindSocialAccountsForTenantResponse,
			SocialAccountItem
		>(
			this._Http,
			cursor => new HttpRequestMessage(
				HttpMethod.Get,
				CursorWalkAssertions.AppendCursor(
					"/social-accounts/?limit=1&sort_id=updated_at&sort_order=asc",
					cursor
				)
			)
				.WithSessionToken(token)
				.WithTenantId(tenantId),
			page => page.Data,
			page => page.NextCursor
		);

		// The walk covers exactly our rows, each once, in order.
		var updatedAtById = seededIds
			.Zip(seededOrder, (id, c) => (id, c))
			.ToDictionary(x => x.id, x => x.c);
		var visitedOrder = CursorWalkAssertions.ShouldVisitEachOnceInOrder(
			items.Select(a => a.Id),
			seededIds,
			seededIds.OrderBy(id => updatedAtById[id]).ThenBy(id => id).ToList()
		);

		// Assert the OBSERVED UpdatedAt order from the DB: ascending and equal
		// to the seeded-but-sorted order, NOT the insertion order.
		List<DateTime> observedOrder;
		{
			await using var dbContext = this._Fixture.OpenDb();
			observedOrder = await dbContext.Context.SocialAccount
				.Where(a => a.Id.HasValue && visitedOrder.Contains(a.Id.Value))
				.OrderBy(a => a.Id.HasValue ? visitedOrder.IndexOf(a.Id.Value) : -1)
				.Select(a => a.UpdatedAt)
				.ToListAsync();
		}
		observedOrder.Should().Equal(seededOrder.OrderBy(x => x).ToList());
		observedOrder.Should().NotEqual(seededOrder);
	}

	[Fact]
	public async Task ItShouldReturnBadRequestWhenCursorRecordIsMissing() {
		var (tenantId, token) = await this._LoginAsAcmeAdminAsync();

		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			$"/social-accounts/?cursor={Guid.NewGuid()}"
		)
			.WithSessionToken(token)
			.WithTenantId(tenantId);

		using var response = await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
	}

	private async Task<(Guid TenantId, string Token)> _LoginAsAcmeAdminAsync() {
		var (_, tenantId) = await this._AuthClient.LoginAsStaffWithTenantAsync(SeedConstants.Tenants.AcmeName);
		var token = await this._AuthClient.LoginAsAcmeAdminAsync();
		return (tenantId, token);
	}

	private async Task<Guid> _ConnectAsync(
		Guid tenantId,
		string token,
		string prefix
	) {
		using var request = new HttpRequestMessage(
			HttpMethod.Post, "/social-accounts/connect"
		).WithSessionToken(token).WithTenantId(tenantId);
		request.Content = JsonContent.Create(new {
			identifier = $"{prefix}@example.com",
			appPassword = "app-password-789",
		});
		using var response = await this._Http.SendAsync(request);
		response.EnsureSuccessStatusCode();
		var created = await response.Content
			.ReadFromJsonAsync<SocialAccountCreated>();
		Assert.NotNull(created);
		return created.Required().Id;
	}

	private async Task _SetCreatedAtAsync(Guid accountId, DateTime createdAt) {
		await using var dbContext = this._Fixture.OpenDb();

		var account = await dbContext.Context.SocialAccount
			.Where(a => a.Id == accountId)
			.FirstAsync();
		account.CreatedAt = createdAt;
		await dbContext.Context.SaveChangesAsync();
	}

	private async Task _SetUpdatedAtAsync(Guid accountId, DateTime updatedAt) {
		await using var dbContext = this._Fixture.OpenDb();

		// Direct UPDATE bypasses the audit interceptor that would otherwise
		// stamp UpdatedAt = now on every Modified save.
		await dbContext.Context.Database.ExecuteSqlRawAsync(
			"UPDATE social_accounts SET updated_at = {0} WHERE id = {1}",
			updatedAt, accountId
		);
	}

	private sealed record SocialAccountCreated {
		public Guid Id { get; init; }
	}

	private sealed record FindSocialAccountsForTenantResponse {
		public List<SocialAccountItem> Data { get; init; } = [];
		public string? NextCursor { get; init; }
	}

	private sealed record SocialAccountItem {
		public Guid Id { get; init; }
	}

	private async Task _SwapSocialAccountIdsAsync(Guid idA, Guid idB) {
		await using var dbContext = this._Fixture.OpenDb();
		var temp = Guid.NewGuid();
		await dbContext.Context.Database.ExecuteSqlRawAsync(
			"UPDATE social_accounts SET id = {0} WHERE id = {1}",
			temp, idA);
		await dbContext.Context.Database.ExecuteSqlRawAsync(
			"UPDATE social_accounts SET id = {0} WHERE id = {1}",
			idA, idB);
		await dbContext.Context.Database.ExecuteSqlRawAsync(
			"UPDATE social_accounts SET id = {0} WHERE id = {1}",
			idB, temp);
	}
}
