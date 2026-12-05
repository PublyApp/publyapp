using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.DependencyInjection;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib.Testing.Fixtures;

namespace PublyApp.Api.Lib.Testing.Helpers;

/// <summary>
/// AppDbContext factories shared by specs that need a context outside the
/// fixture's request scope.
/// </summary>
internal static class SpecDbHelper {
	/// <summary>
	/// New context built from a fresh async scope's connection string.
	/// </summary>
	public static async Task<AppDbContext> CreateDbContextAsync(ApiFixture fixture) {
		var connectionString = await SpecDbHelper.GetConnectionStringFromScopeAsync(fixture);

		return new AppDbContext(
			new DbContextOptionsBuilder<AppDbContext>()
				.UseNpgsql(connectionString)
				.Options
		);
	}

	/// <summary>Connection string read through the fixture's OpenDb handle.</summary>
	public static async Task<string> GetConnectionStringAsync(ApiFixture fixture) {
		await using var db = fixture.OpenDb();
		var connectionString = db.Context.Database.GetConnectionString();

		if (connectionString is null) {
			throw new InvalidOperationException(
				"Test database connection string was unexpectedly null."
			);
		}

		return connectionString;
	}

	/// <summary>Sync context factory (AuditLog, Impersonation, Email job specs).</summary>
	public static AppDbContext CreateDbContext(ApiFixture fixture) {
		using var scope = fixture.Factory.Services.CreateScope();
		var connectionString = scope.ServiceProvider
			.GetRequiredService<AppDbContext>()
			.Database.GetConnectionString();

		if (connectionString is null) {
			throw new InvalidOperationException("Test database connection string was null.");
		}

		return new AppDbContext(
			new DbContextOptionsBuilder<AppDbContext>()
				.UseNpgsql(connectionString)
				.Options
		);
	}

	/// <summary>Connection string read through a fresh async scope.</summary>
	public static async Task<string> GetConnectionStringFromScopeAsync(ApiFixture fixture) {
		await using var scope = fixture.Factory.Services.CreateAsyncScope();
		var connectionString = scope.ServiceProvider
			.GetRequiredService<AppDbContext>()
			.Database.GetConnectionString();

		if (connectionString is null) {
			throw new InvalidOperationException(
				"Test database connection string was unexpectedly null."
			);
		}

		return connectionString;
	}

	/// <summary>Context factory with an optional save-changes interceptor.</summary>
	public static async Task<AppDbContext> CreateDbContextWithInterceptorAsync(
		ApiFixture fixture,
		SaveChangesInterceptor? interceptor = null
	) {
		var connectionString = await SpecDbHelper.GetConnectionStringFromScopeAsync(fixture);

		var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(connectionString);
		if (interceptor is not null) {
			options.AddInterceptors(interceptor);
		}

		return new AppDbContext(options.Options);
	}

	/// <summary>Base connection string from a sync scope.</summary>
	public static string GetBaseConnectionString(ApiFixture fixture) {
		using var scope = fixture.Factory.Services.CreateScope();
		var connectionString = scope.ServiceProvider
			.GetRequiredService<AppDbContext>()
			.Database.GetConnectionString();

		if (connectionString is null) {
			throw new InvalidOperationException("Test database connection string was null.");
		}

		return connectionString;
	}

	/// <summary>Test connection string from a sync scope.</summary>
	public static string GetTestConnectionString(ApiFixture fixture) {
		using var scope = fixture.Factory.Services.CreateScope();
		var connectionString = scope.ServiceProvider
			.GetRequiredService<AppDbContext>()
			.Database.GetConnectionString();

		if (connectionString is null) {
			throw new InvalidOperationException("Test database connection string was unexpectedly null.");
		}

		return connectionString;
	}

	/// <summary>
	/// Three-step swap of two primary keys through a temporary id, for the
	/// tables whose cursor tiebreaker the keyset specs exercise.
	/// </summary>
	public static async Task SwapIdsAsync<TEntity>(
		ApiFixture fixture,
		Guid idA,
		Guid idB
	) where TEntity : class {
		await using var db = fixture.OpenDb();

		var table = db.Context.Set<TEntity>().EntityType.GetTableName();
		if (table is null) {
			throw new InvalidOperationException(
				$"No table is mapped for {typeof(TEntity).Name}."
			);
		}

		var temp = Guid.NewGuid();
		var sql = $"UPDATE {table} SET id = {{0}} WHERE id = {{1}}";

		await db.Context.Database.ExecuteSqlRawAsync(sql, temp, idA);
		await db.Context.Database.ExecuteSqlRawAsync(sql, idA, idB);
		await db.Context.Database.ExecuteSqlRawAsync(sql, idB, temp);
	}
}
