using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

using Npgsql;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Testing.Fixtures;

using Xunit;

namespace PublyApp.Api.Migrations;

// Starts just before the repair, stores post links in the three columns that keep them, applies
// the repair, then runs it a second time.
public sealed class RepairBlueskyPostLinksSpec : IAsyncLifetime {
	private const string _PreviousMigrationId = "20261224153501_AddAggregatorWebhookToConnections";
	private const string _RepairMigrationId = "20261225090000_RepairBlueskyPostLinks";
	private const string _Wrong = "https://bsky.app/role/did:plc:abc/post/3k2x";
	private const string _Right = "https://bsky.app/profile/did:plc:abc/post/3k2x";

	private static readonly string[] _Tables = [
		"publications",
		"publication_publish_attempts",
		"publication_segment_results",
	];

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
	public async Task ItShouldRepairOnlyTheWrongPrefixAndStayIdempotent() {
		await using var dbContext = new AppDbContext(
			new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(this._ConnectionString.Required()).Options
		);
		var migrator = dbContext.GetService<IMigrator>();
		await migrator.MigrateAsync(RepairBlueskyPostLinksSpec._PreviousMigrationId);

		var untouched = new[] {
			RepairBlueskyPostLinksSpec._Right,
			"https://social.example/@me/110",
			"https://example.com/?next=https://bsky.app/role/did:plc:abc/post/3k2x",
			"https://bsky.app/roles/did:plc:abc",
			"http://bsky.app/role/did:plc:abc/post/3k2x",
			"",
		};
		await using var connection = new NpgsqlConnection(this._ConnectionString.Required());
		await connection.OpenAsync();
		foreach (var table in RepairBlueskyPostLinksSpec._Tables) {
			await RepairBlueskyPostLinksSpec._InsertAsync(connection, table, RepairBlueskyPostLinksSpec._Wrong);
			foreach (var url in untouched) {
				await RepairBlueskyPostLinksSpec._InsertAsync(connection, table, url);
			}
		}

		await migrator.MigrateAsync(RepairBlueskyPostLinksSpec._RepairMigrationId);

		foreach (var table in RepairBlueskyPostLinksSpec._Tables) {
			var expected = new[] { RepairBlueskyPostLinksSpec._Right }
				.Concat(untouched)
				.Order(StringComparer.Ordinal);
			(await RepairBlueskyPostLinksSpec._ReadAsync(connection, table)).Should().Equal(expected, table);
		}

		// Run it again over the repaired data, with one new wrong row: only that row changes.
		await RepairBlueskyPostLinksSpec._InsertAsync(connection, "publications", RepairBlueskyPostLinksSpec._Wrong);
		await migrator.MigrateAsync(RepairBlueskyPostLinksSpec._PreviousMigrationId);
		await migrator.MigrateAsync(RepairBlueskyPostLinksSpec._RepairMigrationId);

		(await RepairBlueskyPostLinksSpec._ReadAsync(connection, "publications")).Should().Equal(
			new[] { RepairBlueskyPostLinksSpec._Right, RepairBlueskyPostLinksSpec._Right }
				.Concat(untouched)
				.Order(StringComparer.Ordinal)
		);
	}

	private static async Task _InsertAsync(NpgsqlConnection connection, string table, string url) {
		var columns = table switch {
			"publications" =>
				"(id, tenant_id, post_id, social_account_id, status, scheduled_at_utc, scheduled_time_zone, "
				+ "idempotency_key, attempts, created_at, updated_at, is_deleted, external_url) "
				+ "VALUES (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 10, "
				+ "now(), 'Etc/UTC', gen_random_uuid()::text, 0, now(), now(), false, @url)",
			"publication_publish_attempts" =>
				"(id, tenant_id, publication_id, segment_position, attempt_number, idempotency_key, operation, "
				+ "content_fingerprint, submission_state, created_at, updated_at, is_deleted, external_url) "
				+ "VALUES (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 0, 1, gen_random_uuid()::text, "
				+ "'create', 'fp', 1, now(), now(), false, @url)",
			_ =>
				"(id, tenant_id, publication_id, segment_position, external_record_id, external_cid, "
				+ "created_at, updated_at, is_deleted, external_url) "
				+ "VALUES (gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 0, 'r', 'c', "
				+ "now(), now(), false, @url)",
		};
		// The seeded rows point at nothing: foreign keys are skipped for this session only.
		await using var command = new NpgsqlCommand(
			$"SET session_replication_role = replica; INSERT INTO {table} {columns}",
			connection
		);
		command.Parameters.AddWithValue("url", url);
		await command.ExecuteNonQueryAsync();
	}

	private static async Task<List<string>> _ReadAsync(NpgsqlConnection connection, string table) {
		await using var command = new NpgsqlCommand(
			$"SELECT external_url FROM {table} ORDER BY external_url COLLATE \"C\"",
			connection
		);
		var urls = new List<string>();
		await using var reader = await command.ExecuteReaderAsync();
		while (await reader.ReadAsync()) {
			urls.Add(reader.GetString(0));
		}

		return urls;
	}
}
