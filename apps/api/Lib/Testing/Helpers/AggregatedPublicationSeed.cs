using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Modules.Aggregators.Entities;
using PublyApp.Api.Modules.Aggregators.Fakes;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Aggregators.Services;
using PublyApp.Api.Modules.Posts.Entities;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Jobs;
using PublyApp.Api.Modules.Publishing.Lib;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Services;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Users.Entities;

namespace PublyApp.Api.Lib.Testing.Helpers;

internal sealed record SeededAggregatedPublication(
	Guid TenantId,
	Guid AccountId,
	Guid ConnectionId,
	Guid Id,
	string IdempotencyKey
);

/// <summary>A scheduled Facebook post of a new organisation connected to the fake aggregator.</summary>
internal static class AggregatedPublicationSeed {
	public static async Task<SeededAggregatedPublication> CreateAsync(ApiFixture fixture) {
		await using var scope = fixture.Factory.Services.CreateAsyncScope();
		var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
		var tenant = new Tenant {
			Name = $"agg-{Guid.NewGuid():N}",
			Code = Guid.NewGuid().ToString("N")[..10],
			Status = TenantStatus.Active,
			MaxUsers = 10,
		};
		var user = new User { Email = $"agg-{Guid.NewGuid():N}@example.com", Password = "unused", IsVerified = true };
		db.Tenant.Add(tenant);
		db.User.Add(user);
		await db.SaveChangesAsync();

		var tenantId = tenant.GetRequiredId();
		var key = $"sk_{Guid.NewGuid():N}";
		fixture.Factory.Services.GetRequiredService<FakeAggregatorServer>().ValidKeys.Add(key);
		var post = new Post { TenantId = tenantId, Body = "hello page", CreatedByUserId = user.GetRequiredId() };
		var account = new SocialAccount {
			TenantId = tenantId,
			Provider = SocialProvider.Facebook,
			ExternalAccountId = $"z-{Guid.NewGuid():N}",
			DisplayHandle = "Page",
			ProtectedCredentials = string.Empty,
			CredentialType = SocialCredentialType.Aggregated,
			DeliveryRoute = DeliveryRoute.Aggregator,
			AggregatorKind = AggregatorKind.Zernio,
			AggregatorAccountId = $"z-{Guid.NewGuid():N}",
		};
		var connection = new AggregatorConnection {
			TenantId = tenantId,
			Kind = AggregatorKind.Zernio,
			ProtectedApiKey = scope.ServiceProvider.GetRequiredService<ICredentialProtector>()
				.Protect(key, AggregatorConnectionService.PurposeFor(AggregatorKind.Zernio)),
			KeyHint = key[^4..],
		};
		db.AddRange(post, account, connection);
		await db.SaveChangesAsync();

		var id = Guid.CreateVersion7();
		var publication = new Publication {
			Id = id,
			TenantId = tenantId,
			PostId = post.GetRequiredId(),
			SocialAccountId = account.GetRequiredId(),
			ScheduledAtUtc = DateTime.UtcNow,
			ScheduledTimeZone = "Etc/UTC",
			IdempotencyKey = PublicationIdempotencyKey.For(id),
		};
		db.Publication.Add(publication);
		await db.SaveChangesAsync();
		return new SeededAggregatedPublication(
			tenantId, account.GetRequiredId(), connection.GetRequiredId(), id, publication.IdempotencyKey
		);
	}

	/// <summary>Runs one publishing job as the worker does: a new context scoped to the job's tenant.</summary>
	public static async Task<JobOutcome> RunJobAsync<TPayload>(
		ApiFixture fixture,
		Guid tenantId,
		string jobType,
		TPayload payload
	) {
		await using var scope = fixture.Factory.Services.CreateAsyncScope();
		scope.ServiceProvider.GetRequiredService<AppDbContext>().ScopeToTenant(tenantId);
		IJobHandler handler = jobType == PublishingJobs.ReadAggregatedPostV1.JobType
			? ActivatorUtilities.CreateInstance<ReadAggregatedPostJobHandler>(scope.ServiceProvider)
			: ActivatorUtilities.CreateInstance<PublishPublicationJobHandler>(scope.ServiceProvider);
		return await handler.HandleAsync(
			new JobContext {
				JobId = Guid.NewGuid(),
				JobType = jobType,
				Payload = JobJson.Serialize(payload),
				Attempts = 0,
				MaxAttempts = 3,
				TenantId = tenantId,
			},
			CancellationToken.None
		);
	}
}
