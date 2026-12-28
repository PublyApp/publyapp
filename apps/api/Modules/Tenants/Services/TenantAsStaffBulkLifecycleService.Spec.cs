using System.Data.Common;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Logging.Abstractions;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Messaging.Email;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Uploads.Services;

using Xunit;

namespace PublyApp.Api.Modules.Tenants.Services;

public sealed class TenantAsStaffBulkLifecycleServiceSpec
	: IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;

	public TenantAsStaffBulkLifecycleServiceSpec(ApiFixture fixture) {
		this._Fixture = fixture;
	}

	[Fact]
	public async Task
	ItShouldProcessDistinctSuspendTargetsWithSingleBatch() {
		var firstActiveTenantId = await this._SeedTenantAsync(TenantStatus.Active);
		var secondActiveTenantId = await this._SeedTenantAsync(TenantStatus.Active);
		var suspendedTenantId = await this._SeedTenantAsync(TenantStatus.Suspended);
		var missingTenantId = Guid.NewGuid();
		var setup = await this._CreateServiceAsync();

		await using var serviceDbContext = setup.DbContext;
		var result = await setup.Service.BulkSuspendAsync([
			firstActiveTenantId,
			firstActiveTenantId,
			secondActiveTenantId,
			suspendedTenantId,
			missingTenantId,
		]);

		result.SucceededCount.Should().Be(2);
		result.FailedCount.Should().Be(2);
		result.FailedItems.Should().ContainSingle(item =>
			item.TenantId == suspendedTenantId
			&& item.Error == "Already suspended" && item.ErrorKey == "tenant-already-suspended"
		);
		result.FailedItems.Should().ContainSingle(item =>
			item.TenantId == missingTenantId
			&& item.Error == "Tenant not found" && item.ErrorKey == "tenant-not-found"
		);
		setup.Interceptor.TenantSelectCount.Should().Be(1);
		setup.Interceptor.TenantUpdateCount.Should().Be(1);

		(await this._GetTenantAsync(firstActiveTenantId)).Status
			.Should().Be(TenantStatus.Suspended);
		(await this._GetTenantAsync(secondActiveTenantId)).Status
			.Should().Be(TenantStatus.Suspended);
	}

	[Fact]
	public async Task
	ItShouldProcessDistinctReactivateTargetsWithSingleBatch() {
		var firstSuspendedTenantId = await this._SeedTenantAsync(TenantStatus.Suspended);
		var secondSuspendedTenantId = await this._SeedTenantAsync(TenantStatus.Suspended);
		var activeTenantId = await this._SeedTenantAsync(TenantStatus.Active);
		var missingTenantId = Guid.NewGuid();
		var setup = await this._CreateServiceAsync();

		await using var serviceDbContext = setup.DbContext;
		var result = await setup.Service.BulkReactivateAsync([
			firstSuspendedTenantId,
			firstSuspendedTenantId,
			secondSuspendedTenantId,
			activeTenantId,
			missingTenantId,
		]);

		result.SucceededCount.Should().Be(2);
		result.FailedCount.Should().Be(2);
		result.FailedItems.Should().ContainSingle(item =>
			item.TenantId == activeTenantId
			&& item.Error == "Tenant is not suspended" && item.ErrorKey == "tenant-not-suspended"
		);
		result.FailedItems.Should().ContainSingle(item =>
			item.TenantId == missingTenantId
			&& item.Error == "Tenant not found" && item.ErrorKey == "tenant-not-found"
		);
		setup.Interceptor.TenantSelectCount.Should().Be(1);
		setup.Interceptor.TenantUpdateCount.Should().Be(1);

		(await this._GetTenantAsync(firstSuspendedTenantId)).Status
			.Should().Be(TenantStatus.Active);
		(await this._GetTenantAsync(secondSuspendedTenantId)).Status
			.Should().Be(TenantStatus.Active);
	}

	[Fact]
	public async Task
	ItShouldProcessDistinctDeleteTargetsWithSingleBatch() {
		var firstSuspendedTenantId = await this._SeedTenantAsync(TenantStatus.Suspended);
		var secondSuspendedTenantId = await this._SeedTenantAsync(TenantStatus.Suspended);
		var activeTenantId = await this._SeedTenantAsync(TenantStatus.Active);
		var missingTenantId = Guid.NewGuid();
		var setup = await this._CreateServiceAsync();

		await using var serviceDbContext = setup.DbContext;
		var result = await setup.Service.BulkDeleteAsync([
			firstSuspendedTenantId,
			firstSuspendedTenantId,
			secondSuspendedTenantId,
			activeTenantId,
			missingTenantId,
		]);

		result.SucceededCount.Should().Be(2);
		result.FailedCount.Should().Be(2);
		result.FailedItems.Should().ContainSingle(item =>
			item.TenantId == activeTenantId
			&& item.Error == "Tenant is not suspended" && item.ErrorKey == "tenant-not-suspended-cannot-delete"
		);
		result.FailedItems.Should().ContainSingle(item =>
			item.TenantId == missingTenantId
			&& item.Error == "Tenant not found" && item.ErrorKey == "tenant-not-found"
		);
		setup.Interceptor.TenantSelectCount.Should().Be(1);
		setup.Interceptor.TenantUpdateCount.Should().Be(1);

		(await this._GetTenantAsync(firstSuspendedTenantId)).IsDeleted
			.Should().BeTrue();
		(await this._GetTenantAsync(secondSuspendedTenantId)).IsDeleted
			.Should().BeTrue();
	}

	[Fact]
	public async Task
	ItShouldExcludeConcurrentlySuspendedTenantFromBulkSuspendSuccesses() {
		var raceTenantId = await this._SeedTenantAsync(TenantStatus.Active);
		var stableTenantId = await this._SeedTenantAsync(TenantStatus.Active);
		var setup = await this._CreateServiceAsync(cancellationToken =>
			this._SetTenantStatusAsync(
				raceTenantId,
				TenantStatus.Suspended,
				cancellationToken
			)
		);

		await using var serviceDbContext = setup.DbContext;
		var result = await setup.Service.BulkSuspendAsync([
			raceTenantId,
			stableTenantId,
		]);

		result.SucceededCount.Should().Be(1);
		result.FailedCount.Should().Be(1);
		result.SucceededIds.Should().Equal(stableTenantId);
		result.FailedItems.Should().ContainSingle(item =>
			item.TenantId == raceTenantId
			&& item.Error == "Already suspended" && item.ErrorKey == "tenant-already-suspended"
		);
	}

	[Fact]
	public async Task
	ItShouldExcludeConcurrentlyReactivatedTenantFromBulkReactivateSuccesses() {
		var raceTenantId = await this._SeedTenantAsync(TenantStatus.Suspended);
		var stableTenantId = await this._SeedTenantAsync(TenantStatus.Suspended);
		var setup = await this._CreateServiceAsync(cancellationToken =>
			this._SetTenantStatusAsync(
				raceTenantId,
				TenantStatus.Active,
				cancellationToken
			)
		);

		await using var serviceDbContext = setup.DbContext;
		var result = await setup.Service.BulkReactivateAsync([
			raceTenantId,
			stableTenantId,
		]);

		result.SucceededCount.Should().Be(1);
		result.FailedCount.Should().Be(1);
		result.SucceededIds.Should().Equal(stableTenantId);
		result.FailedItems.Should().ContainSingle(item =>
			item.TenantId == raceTenantId
			&& item.Error == "Tenant is not suspended" && item.ErrorKey == "tenant-not-suspended"
		);
	}

	[Fact]
	public async Task
	ItShouldExcludeConcurrentlyReactivatedTenantFromBulkDeleteSuccesses() {
		var raceTenantId = await this._SeedTenantAsync(TenantStatus.Suspended);
		var stableTenantId = await this._SeedTenantAsync(TenantStatus.Suspended);
		var setup = await this._CreateServiceAsync(cancellationToken =>
			this._SetTenantStatusAsync(
				raceTenantId,
				TenantStatus.Active,
				cancellationToken
			)
		);

		await using var serviceDbContext = setup.DbContext;
		var result = await setup.Service.BulkDeleteAsync([
			raceTenantId,
			stableTenantId,
		]);

		result.SucceededCount.Should().Be(1);
		result.FailedCount.Should().Be(1);
		result.SucceededIds.Should().Equal(stableTenantId);
		result.FailedItems.Should().ContainSingle(item =>
			item.TenantId == raceTenantId
			&& item.Error == "Tenant is not suspended" && item.ErrorKey == "tenant-not-suspended-cannot-delete"
		);
		(await this._GetTenantAsync(raceTenantId)).IsDeleted.Should().BeFalse();
	}

	[Fact]
	public async Task ItShouldReturnEmptyResultsForAllBulkActionsWithoutTenantIds() {
		var setup = await this._CreateServiceAsync();
		await using var serviceDbContext = setup.DbContext;

		var suspendResult = await setup.Service.BulkSuspendAsync([]);
		var reactivateResult = await setup.Service.BulkReactivateAsync([]);
		var deleteResult = await setup.Service.BulkDeleteAsync([]);

		suspendResult.SucceededCount.Should().Be(0);
		suspendResult.FailedCount.Should().Be(0);
		suspendResult.FailedItems.Should().BeEmpty();
		suspendResult.SucceededIds.Should().BeEmpty();
		reactivateResult.SucceededCount.Should().Be(0);
		reactivateResult.FailedCount.Should().Be(0);
		reactivateResult.FailedItems.Should().BeEmpty();
		reactivateResult.SucceededIds.Should().BeEmpty();
		deleteResult.SucceededCount.Should().Be(0);
		deleteResult.FailedCount.Should().Be(0);
		deleteResult.FailedItems.Should().BeEmpty();
		deleteResult.SucceededIds.Should().BeEmpty();
		setup.Interceptor.TenantSelectCount.Should().Be(0);
		setup.Interceptor.TenantUpdateCount.Should().Be(0);
	}

	[Fact]
	public async Task ItShouldReportPendingTenantAsNotActiveForBulkSuspend() {
		var pendingTenantId = await this._SeedTenantAsync(TenantStatus.Pending);
		var setup = await this._CreateServiceAsync();

		await using var serviceDbContext = setup.DbContext;
		var result = await setup.Service.BulkSuspendAsync([pendingTenantId]);

		result.SucceededCount.Should().Be(0);
		result.FailedCount.Should().Be(1);
		result.FailedItems.Should().ContainSingle(item =>
			item.TenantId == pendingTenantId
			&& item.Error == "Tenant is not active" && item.ErrorKey == "tenant-not-active-cannot-suspend"
		);
		result.SucceededIds.Should().BeEmpty();
		setup.Interceptor.TenantSelectCount.Should().Be(1);
		setup.Interceptor.TenantUpdateCount.Should().Be(0);

		(await this._GetTenantAsync(pendingTenantId)).Status
			.Should().Be(TenantStatus.Pending);
	}

	private async Task<Guid> _SeedTenantAsync(TenantStatus status) {
		return await TenantTestHelper.SeedTenantAsync(
			this._Fixture,
			$"Bulk Lifecycle Service {Guid.NewGuid():N}",
			status: status
		);
	}

	private async Task<Tenant> _GetTenantAsync(Guid tenantId) {
		await using var db = this._Fixture.OpenDb();

		return await db.Context.Tenant
			.IgnoreQueryFilters()
			.SingleAsync(tenant => tenant.Id == tenantId);
	}

	private async Task _SetTenantStatusAsync(
		Guid tenantId,
		TenantStatus status,
		CancellationToken cancellationToken
	) {
		await using var db = this._Fixture.OpenDb();

		_ = await db.Context.Tenant
			.Where(tenant => tenant.Id == tenantId && !tenant.IsDeleted)
			.ExecuteUpdateAsync(
				setters => setters
					.SetProperty(tenant => tenant.Status, status)
					.SetProperty(tenant => tenant.UpdatedAt, DateTime.UtcNow),
				cancellationToken
			);
	}

	private async Task<ServiceSetup> _CreateServiceAsync(
		Func<CancellationToken, Task>? beforeTenantUpdateAsync = null
	) {
		var connectionString = await SpecDbHelper.GetConnectionStringAsync(this._Fixture);
		var interceptor = new TenantCommandInterceptor(beforeTenantUpdateAsync);
		var options = new DbContextOptionsBuilder<AppDbContext>()
			.UseNpgsql(connectionString)
			.AddInterceptors(interceptor)
			.Options;
		var dbContext = new AppDbContext(options);
		var service = new TenantAsStaffService(
			dbContext,
			new InvitationEmailOutboxSignal(),
			new UploadAssetReferenceService(dbContext),
			NullLogger<TenantAsStaffService>.Instance
		);

		return new ServiceSetup(dbContext, service, interceptor);
	}


	private sealed record ServiceSetup(
		AppDbContext DbContext,
		TenantAsStaffService Service,
		TenantCommandInterceptor Interceptor
	);

	private sealed class TenantCommandInterceptor : DbCommandInterceptor {
		private readonly List<string> _CommandTexts = [];
		private readonly Func<CancellationToken, Task>? _BeforeTenantUpdateAsync;
		private bool _HasRunBeforeUpdate;

		public TenantCommandInterceptor(
			Func<CancellationToken, Task>? beforeTenantUpdateAsync
		) {
			this._BeforeTenantUpdateAsync = beforeTenantUpdateAsync;
		}

		public int TenantSelectCount {
			get {
				return this._CommandTexts.Count(commandText =>
					TenantAsStaffBulkLifecycleServiceSpec.TenantCommandInterceptor._IsTenantCommand(commandText, "SELECT")
				);
			}
		}

		public int TenantUpdateCount {
			get {
				return this._CommandTexts.Count(commandText =>
					TenantAsStaffBulkLifecycleServiceSpec.TenantCommandInterceptor._IsTenantCommand(commandText, "UPDATE")
				);
			}
		}

		public override async ValueTask<InterceptionResult<DbDataReader>>
		ReaderExecutingAsync(
			DbCommand command,
			CommandEventData eventData,
			InterceptionResult<DbDataReader> result,
			CancellationToken cancellationToken = default
		) {
			this._CommandTexts.Add(command.CommandText);
			await this._RunBeforeTenantUpdateAsync(command, cancellationToken);
			return result;
		}

		public override async ValueTask<InterceptionResult<int>>
		NonQueryExecutingAsync(
			DbCommand command,
			CommandEventData eventData,
			InterceptionResult<int> result,
			CancellationToken cancellationToken = default
		) {
			this._CommandTexts.Add(command.CommandText);
			await this._RunBeforeTenantUpdateAsync(command, cancellationToken);
			return result;
		}

		private async Task _RunBeforeTenantUpdateAsync(
			DbCommand command,
			CancellationToken cancellationToken
		) {
			if (
				this._HasRunBeforeUpdate
				|| this._BeforeTenantUpdateAsync is null
				|| !TenantAsStaffBulkLifecycleServiceSpec.TenantCommandInterceptor._IsTenantCommand(command.CommandText, "UPDATE")
			) {
				return;
			}

			this._HasRunBeforeUpdate = true;
			await this._BeforeTenantUpdateAsync(cancellationToken);
		}

		private static bool _IsTenantCommand(
			string commandText,
			string operation
		) {
			return commandText.TrimStart()
				.StartsWith(operation, StringComparison.OrdinalIgnoreCase)
				&& commandText.Contains(
					"tenants",
					StringComparison.OrdinalIgnoreCase
				);
		}
	}

}
