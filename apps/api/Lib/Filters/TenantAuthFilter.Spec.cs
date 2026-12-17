
using System.Net;

using FluentAssertions;

using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Tenants.Services;

using Xunit;

using AppRoutes = PublyApp.Api.Lib.Routes.Routes;

namespace PublyApp.Api.Lib.Filters;

// This class, GetTenantAsStaffSpec, GetUserTenantsForPickerSpec, and
// UpdateTenantAsStaffSpec all suspend/reactivate/rename/edit-notes on the
// shared seeded Acme tenant (looked up by name) and restore it in a
// best-effort `finally`. Sharing this DisableParallelization collection stops
// them from racing each other's mutation window; other classes that only
// *read* Acme by name (e.g. via TenantTestHelper.GetTenantIdByNameAsync) are
// unaffected since they run in their own default collections.
[CollectionDefinition("AcmeTenantMutation", DisableParallelization = true)]
public class AcmeTenantMutationCollection;

[Collection("AcmeTenantMutation")]
public sealed class TenantAuthFilterSpec
	: IClassFixture<ApiFixture> {
	// The real tenant-scoped profile endpoint sits behind tenantGroup,
	// which applies session + tenant header + tenant auth. Probing it keeps
	// this spec honest: a real handler answers, not a stub.
	private static string _GetTestEndpoint() {
		return PathUtils.Join(
			AppRoutes.Tenant.Root,
			AppRoutes.Account.ForTenant.Root,
			AppRoutes.Account.ForTenant.Profile
		);
	}

	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public TenantAuthFilterSpec(
		ApiFixture fixture
	) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	[Fact]
	public async Task
	ItShouldReturnOkForActiveTenant() {
		var (_, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			TenantAuthFilterSpec._GetTestEndpoint()
		)
			.WithSessionToken(acmeAdminToken)
			.WithTenantId(acmeId);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.OK);
	}

	[Fact]
	public async Task
	ItShouldReturn403ForSuspendedTenant() {
		var (staffToken, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		// Suspend Acme
		using var suspend =
			await TenantTestHelper.SuspendTenantAsync(
				this._Http, staffToken, acmeId
			);
		suspend.StatusCode.Should().Be(HttpStatusCode.OK);

		try {
			var acmeAdminToken =
				await this._AuthClient.LoginAsAcmeAdminAsync();

			using var request = new HttpRequestMessage(
				HttpMethod.Get,
				TenantAuthFilterSpec._GetTestEndpoint()
			)
				.WithSessionToken(acmeAdminToken)
				.WithTenantId(acmeId);

			using var response =
				await this._Http.SendAsync(request);

			response.StatusCode.Should()
				.Be(HttpStatusCode.Forbidden);

			await response.ShouldBeProblemAsync("tenant-suspended");
		} finally {
			using var cleanup =
				await TenantTestHelper
					.ReactivateTenantAsync(
						this._Http, staffToken, acmeId
					);
		}
	}

	[Fact]
	public async Task
	ItShouldReturn403ForMemberOfSoftDeletedTenant() {
		var (_, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);
		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		await this._SetIsDeletedAsync(acmeId, true);
		try {
			using var request = new HttpRequestMessage(
				HttpMethod.Get,
				TenantAuthFilterSpec._GetTestEndpoint()
			)
				.WithSessionToken(acmeAdminToken)
				.WithTenantId(acmeId);

			using var response = await this._Http.SendAsync(request);

			response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
		} finally {
			await this._SetIsDeletedAsync(acmeId, false);
		}
	}

	private async Task _SetIsDeletedAsync(Guid tenantId, bool isDeleted) {
		await using var db = this._Fixture.OpenDb();

		await db.Context.Tenant
			.IgnoreQueryFilters()
			.Where(t => t.Id == tenantId)
			.ExecuteUpdateAsync(setters => setters
				.SetProperty(t => t.IsDeleted, isDeleted));
	}

	[Fact]
	public async Task
	ItShouldReturn403ForNonMember() {
		var (_, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		// TechStart admin is NOT a member of Acme
		var techStartAdminToken =
			await this._AuthClient.LoginAsync(
				TestConstants.TechStartAdminEmail,
				TestConstants.SeedPassword
			);

		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			TenantAuthFilterSpec._GetTestEndpoint()
		)
			.WithSessionToken(techStartAdminToken)
			.WithTenantId(acmeId);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Forbidden);

		var problem = await response.Content
			.ReadFromJsonAsync<AppProblemDetails>();
		problem.Should().NotBeNull();
		// Non-member gets generic forbidden, NOT
		// "tenant-suspended"
		Assert.NotNull(problem);
		problem.TranslationKey.Should().Be("forbidden");
	}

	[Fact]
	public async Task
	ItShouldReturn403WhenStaffAccessesTenantEndpoint() {
		// Staff user has no tenant membership (mutual
		// exclusivity), so accessing a tenant endpoint
		// should return generic 403
		var (staffToken, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			TenantAuthFilterSpec._GetTestEndpoint()
		)
			.WithSessionToken(staffToken)
			.WithTenantId(acmeId);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Forbidden);

		await response.ShouldBeProblemAsync("forbidden");
	}

	[Fact]
	public async Task
	ItShouldReturn400WhenTenantHeaderMissing() {
		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			TenantAuthFilterSpec._GetTestEndpoint()
		).WithSessionToken(acmeAdminToken);
		// Deliberately NOT setting tenant header

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.BadRequest);

		await response.ShouldBeProblemAsync("tenant-id-required");
	}

	[Fact]
	public async Task
	ItShouldReturn400WhenTenantHeaderIsInvalidGuid() {
		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			TenantAuthFilterSpec._GetTestEndpoint()
		).WithSessionToken(acmeAdminToken);

		request.Headers.TryAddWithoutValidation(
			TestConstants.TenantIdHeader,
			"not-a-valid-guid"
		);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.BadRequest);

		await response.ShouldBeProblemAsync("bad-request");
	}

	[Fact]
	public async Task
	ItShouldReturn401WhenSessionTokenMissing() {
		var (_, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			TenantAuthFilterSpec._GetTestEndpoint()
		).WithTenantId(acmeId);
		// Deliberately NOT setting session token

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Unauthorized);
	}

	[Fact]
	public async Task
	ItShouldReturn401WhenSessionTokenInvalid() {
		var (_, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			TenantAuthFilterSpec._GetTestEndpoint()
		)
			.WithSessionToken("invalid-token")
			.WithTenantId(acmeId);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Unauthorized);
	}

	[Fact]
	public async Task
	ItShouldRestoreAccessAfterReactivation() {
		var (staffToken, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		// Suspend
		using var suspend =
			await TenantTestHelper.SuspendTenantAsync(
				this._Http, staffToken, acmeId
			);
		suspend.StatusCode.Should().Be(HttpStatusCode.OK);

		try {
			// Reactivate
			using var reactivate =
				await TenantTestHelper
					.ReactivateTenantAsync(
						this._Http, staffToken, acmeId
					);
			reactivate.StatusCode.Should()
				.Be(HttpStatusCode.OK);

			// Now access should work
			var acmeAdminToken =
				await this._AuthClient.LoginAsAcmeAdminAsync();

			using var request = new HttpRequestMessage(
				HttpMethod.Get,
				TenantAuthFilterSpec._GetTestEndpoint()
			)
				.WithSessionToken(acmeAdminToken)
				.WithTenantId(acmeId);

			using var response =
				await this._Http.SendAsync(request);

			response.StatusCode.Should()
				.Be(HttpStatusCode.OK);
		} finally {
			// Safety net if reactivate didn't run
			try {
				using var cleanup =
					await TenantTestHelper
						.ReactivateTenantAsync(
							this._Http, staffToken, acmeId
						);
			} catch {
				// Ignore — tenant may already be active
			}
		}
	}

	[Fact]
	public async Task
	ItShouldSetLastActivityAtWhenNullOnTenantScopedRequest() {
		var (_, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		await this._SetLastActivityAtAsync(acmeId, null);

		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			TenantAuthFilterSpec._GetTestEndpoint()
		)
			.WithSessionToken(acmeAdminToken)
			.WithTenantId(acmeId);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.OK);

		var lastActivityAt =
			await this._GetLastActivityAtAsync(acmeId);
		lastActivityAt.Should().NotBeNull();
		lastActivityAt.Required().Should().BeCloseTo(
			DateTime.UtcNow, TimeSpan.FromSeconds(10)
		);
	}

	[Fact]
	public async Task
	ItShouldNotRewriteLastActivityAtWithinThrottleWindow() {
		var (_, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		await this._SetLastActivityAtAsync(acmeId, null);

		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		using (var firstRequest = new HttpRequestMessage(
			HttpMethod.Get,
			TenantAuthFilterSpec._GetTestEndpoint()
		)
			.WithSessionToken(acmeAdminToken)
			.WithTenantId(acmeId)) {
			using var firstResponse =
				await this._Http.SendAsync(firstRequest);
			firstResponse.StatusCode.Should()
				.Be(HttpStatusCode.OK);
		}

		var firstValue =
			await this._GetLastActivityAtAsync(acmeId);
		firstValue.Should().NotBeNull();

		using (var secondRequest = new HttpRequestMessage(
			HttpMethod.Get,
			TenantAuthFilterSpec._GetTestEndpoint()
		)
			.WithSessionToken(acmeAdminToken)
			.WithTenantId(acmeId)) {
			using var secondResponse =
				await this._Http.SendAsync(secondRequest);
			secondResponse.StatusCode.Should()
				.Be(HttpStatusCode.OK);
		}

		var secondValue =
			await this._GetLastActivityAtAsync(acmeId);
		secondValue.Should().Be(firstValue);
	}

	[Fact]
	public async Task
	ItShouldNotSetLastActivityAtForStaffRequests() {
		var (staffToken, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		await this._SetLastActivityAtAsync(acmeId, null);

		var url = PathUtils.Join(
			AppRoutes.Staff.Root,
			AppRoutes.Tenants.ForStaff.Root,
			AppRoutes.Tenants.ForStaff.GetByIdFn(
				acmeId.ToString()
			)
		);

		using var request = new HttpRequestMessage(
			HttpMethod.Get, url
		).WithSessionToken(staffToken);

		using var response =
			await this._Http.SendAsync(request);

		response.StatusCode.Should().Be(HttpStatusCode.OK);

		var lastActivityAt =
			await this._GetLastActivityAtAsync(acmeId);
		lastActivityAt.Should().BeNull();
	}

	[Fact]
	public async Task
	ItShouldNotOverwriteLastActivityAtWhenAlreadyFreshEvenWhenTouchedDirectly() {
		var (_, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		// Within the default 5-minute throttle window, but distinguishable from
		// "now" by far more than any reasonable test-timing slop.
		var freshValue = DateTime.UtcNow.AddMinutes(-1);
		await this._SetLastActivityAtAsync(acmeId, freshValue);

		// Calls the service directly, bypassing TenantAuthFilter's own in-memory
		// pre-check, to prove the ExecuteUpdateAsync WHERE clause itself is the
		// guard: concurrent requests racing on a stale in-memory snapshot must
		// not all issue a write once one of them has already refreshed the row.
		await using var scope =
			this._Fixture.Factory.Services.CreateAsyncScope();
		var tenantService =
			scope.ServiceProvider.GetRequiredService<ITenantService>();
		await tenantService.TouchLastActivityAsync(acmeId);

		var afterValue = await this._GetLastActivityAtAsync(acmeId);
		afterValue.Should().BeCloseTo(freshValue, TimeSpan.FromSeconds(1));
	}

	[Fact]
	public async Task
	ItShouldStillReturnOkWhenTheLastActivityWriteThrows() {
		var (staffToken, acmeId) = await this._AuthClient.LoginAsStaffWithTenantAsync(
			SeedConstants.Tenants.AcmeName
		);

		await this._SetLastActivityAtAsync(acmeId, null);

		var acmeAdminToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		await using var throwingFactory =
			this._Fixture.Factory.WithWebHostBuilder(builder => {
				builder.ConfigureServices(services => {
					services.RemoveAll<ITenantService>();
					services.AddScoped<ITenantService>(sp =>
						new ThrowingTouchTenantService(
							new TenantService(
								sp.GetRequiredService<AppDbContext>()
							)
						));
				});
			});
		using var throwingClient = throwingFactory.CreateClient(
			new WebApplicationFactoryClientOptions {
				HandleCookies = false
			}
		);

		using var request = new HttpRequestMessage(
			HttpMethod.Get,
			TenantAuthFilterSpec._GetTestEndpoint()
		)
			.WithSessionToken(acmeAdminToken)
			.WithTenantId(acmeId);

		using var response =
			await throwingClient.SendAsync(request);

		// The proof this test exists for: an ancillary write failure must not
		// turn an otherwise-valid tenant request into a 500 (round-6 F8).
		response.StatusCode.Should().Be(HttpStatusCode.OK);

		var lastActivityAt =
			await this._GetLastActivityAtAsync(acmeId);
		lastActivityAt.Should().BeNull();
	}

	// Decorates the real TenantService so reads behave normally but the
	// ancillary write always fails, proving TenantAuthFilter isolates that
	// failure from the request's success path.
	private sealed class ThrowingTouchTenantService : ITenantService {
		private readonly ITenantService _Inner;

		public ThrowingTouchTenantService(ITenantService inner) {
			this._Inner = inner;
		}

		public Task<Tenant?> GetTenantByIdAsync(
			Guid tenantId,
			CancellationToken cancellationToken = default
		) {
			return this._Inner.GetTenantByIdAsync(tenantId, cancellationToken);
		}

		public Task<Tenant?> GetTenantByIdIncludingSuspendedAsync(
			Guid tenantId,
			CancellationToken cancellationToken = default
		) {
			return this._Inner.GetTenantByIdIncludingSuspendedAsync(
				tenantId, cancellationToken
			);
		}

		public Task TouchLastActivityAsync(
			Guid tenantId,
			CancellationToken cancellationToken = default
		) {
			throw new InvalidOperationException(
				"simulated last-activity write failure"
			);
		}
	}

	private async Task _SetLastActivityAtAsync(
		Guid tenantId,
		DateTime? value
	) {
		await using var db = this._Fixture.OpenDb();

		await db.Context.Tenant
			.Where(t => t.Id == tenantId)
			.ExecuteUpdateAsync(setters => setters
				.SetProperty(t => t.LastActivityAt, value));
	}

	private async Task<DateTime?> _GetLastActivityAtAsync(
		Guid tenantId
	) {
		await using var db = this._Fixture.OpenDb();

		return await db.Context.Tenant
			.AsNoTracking()
			.Where(t => t.Id == tenantId)
			.Select(t => t.LastActivityAt)
			.SingleAsync();
	}
}
