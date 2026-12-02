using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

using Npgsql;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Modules.Posts.Entities;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Lib;
using PublyApp.Api.Modules.Publishing.Services;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Migrations;

// #2172: the migration is expand-only (one new table, nothing touched). Applying it on a
// database that already holds a post and a publication must leave both readable, resolve
// to the post's own content (no rendition row = no overrides) and cascade-delete a
// rendition with its publication. Dedicated throwaway database: the assertion is about
// the state TRANSITION, so the shared per-class template cannot be used.
public sealed class AddRenditionsSpec : IAsyncLifetime {
	private const string _PreviousMigrationId = "20261016134426_AddOAuthAppRegistrationProvider";

	private PostgresContainerFixture? _ContainerFixture;
	private string? _DbName;
	private string? _ConnectionString;

	public async Task InitializeAsync() {
		this._ContainerFixture = await PostgresContainerFixture.GetSharedAsync();
		this._DbName = $"migtest_{Guid.NewGuid():N}";
		await using var adminConn = new NpgsqlConnection(this._ContainerFixture.Required().AdminConnectionString);
		await adminConn.OpenAsync();
		await using (var createCmd = new NpgsqlCommand($"CREATE DATABASE {this._DbName}", adminConn)) {
			await createCmd.ExecuteNonQueryAsync();
		}

		this._ConnectionString = new NpgsqlConnectionStringBuilder(
			this._ContainerFixture.Required().AdminConnectionString
		) {
			Database = this._DbName.Required(),
			Pooling = false,
		}.ConnectionString;
	}

	public async Task DisposeAsync() {
		NpgsqlConnection.ClearAllPools();
		await using var adminConn = new NpgsqlConnection(this._ContainerFixture.Required().AdminConnectionString);
		await adminConn.OpenAsync();
		await using var dropCmd = new NpgsqlCommand($"DROP DATABASE IF EXISTS {this._DbName}", adminConn);
		await dropCmd.ExecuteNonQueryAsync();
	}

	[Fact]
	public async Task ItShouldApplyOnAPopulatedDatabaseAndKeepExistingPostsPublishingWithoutRenditionRows() {
		await using var db = new AppDbContext(
			new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(this._ConnectionString.Required()).Options
		);
		var migrator = db.GetService<IMigrator>();
		await migrator.MigrateAsync(AddRenditionsSpec._PreviousMigrationId);

		// Only the renditions table differs from the previous schema, so the other
		// entities can be seeded through the current model, except users, social_accounts
		// and publications, which later migrations extended: they are seeded with plain
		// SQL (the current model cannot write to the previous schema).
		var tenant = new Tenant {
			Name = $"mig-{Guid.NewGuid():N}",
			Code = Guid.NewGuid().ToString("N")[..10],
			Status = TenantStatus.Active,
			MaxUsers = 10,
		};
		db.Tenant.Add(tenant);
		await db.SaveChangesAsync();
		// Plain SQL: later migrations extended users (last_sign_in_at), so the current
		// model cannot write to the previous schema.
		var userId = Guid.NewGuid();
		var userEmail = $"mig-{Guid.NewGuid():N}@example.com";
		_ = await db.Database.ExecuteSqlAsync($"""
			INSERT INTO users (id, email, password, status, is_verified, created_at, updated_at, is_deleted)
			VALUES ({userId}, {userEmail}, 'unused', 40, true, now(), now(), false)
			""");
		var post = new Post { TenantId = tenant.GetRequiredId(), Body = "legacy post", CreatedByUserId = userId };
		var accountId = Guid.NewGuid();
		var tenantGuid = tenant.GetRequiredId();
		var externalId = $"did:plc:{Guid.NewGuid():N}";
		var appPassword = (int)SocialCredentialType.AppPassword;
		db.Post.Add(post);
		await db.SaveChangesAsync();
		_ = await db.Database.ExecuteSqlAsync($"""
			INSERT INTO social_accounts (id, tenant_id, provider, external_account_id, display_handle,
				credential_type, protected_credentials, status, created_at, updated_at, is_deleted)
			VALUES ({accountId}, {tenantGuid}, 0, {externalId}, '@legacy.bsky.social',
				{appPassword}, 'enc-spec-blob', 10, now(), now(), false)
			""");
		var publicationId = Guid.NewGuid();
		var scheduledAtUtc = DateTime.UtcNow.AddHours(1);
		_ = await db.Database.ExecuteSqlAsync($"""
			INSERT INTO publications (id, tenant_id, post_id, social_account_id, status,
				scheduled_at_utc, scheduled_time_zone, idempotency_key, attempts,
				created_at, updated_at, is_deleted)
			VALUES ({publicationId}, {tenantGuid}, {post.GetRequiredId()}, {accountId}, 10,
				{scheduledAtUtc}, 'Etc/UTC', 'legacy', 0, now(), now(), false)
			""");
		db.ChangeTracker.Clear();

		var applyRemaining = async () => await migrator.MigrateAsync();
		await applyRemaining.Should().NotThrowAsync("the migration only adds a table");

		var tenantId = tenant.GetRequiredId();
		(await db.Rendition.CountAsync()).Should().Be(0, "no backfill: no row means no overrides");
		var reloaded = await db.Post.AsNoTracking().SingleAsync(p => p.Id == post.Id);
		var effective = await RenditionResolver.ResolveForPublicationAsync(
			db, publicationId, reloaded, CancellationToken.None
		);
		effective.Texts.Should().Equal("legacy post");

		var rendition = new Rendition { TenantId = tenantId, PublicationId = publicationId };
		new RenditionOverrides(new Dictionary<int, string> { [0] = "customized" }, null).WriteTo(rendition);
		db.Rendition.Add(rendition);
		await db.SaveChangesAsync();
		var duplicate = new Rendition { TenantId = tenantId, PublicationId = publicationId };
		db.Rendition.Add(duplicate);
		var second = async () => await db.SaveChangesAsync();
		await second.Should().ThrowAsync<DbUpdateException>("one rendition per publication");
		db.ChangeTracker.Clear();

		_ = await db.Publication.Where(p => p.Id == publicationId).ExecuteDeleteAsync();
		(await db.Rendition.CountAsync()).Should().Be(0, "a rendition is deleted with its publication");
	}
}
