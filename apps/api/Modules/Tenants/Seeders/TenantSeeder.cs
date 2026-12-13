using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data;
using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Data.Seeding;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Seeding;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Tenants.Entities;

namespace PublyApp.Api.Modules.Tenants.Seeders;

/// <summary>
/// Seeds Tenant entities in the database.
/// </summary>
public class TenantSeeder : IEntitySeeder {
	private readonly ILogger<TenantSeeder> _Logger;

	public TenantSeeder(ILogger<TenantSeeder>? logger = null) {
		this._Logger = logger
			?? SeederLoggerUtils.CreateDefault<TenantSeeder>();
	}

	public int Order {
		get {
			return 20;
		}
	}

	public bool IsDemo {
		get {
			return true;
		}
	}

	public async Task SeedAsync(
		AppDbContext dbContext,
		CancellationToken cancellationToken = default
	) {
		var tenantsData = new List<(string Code, string Name, TenantStatus Status)> {
			(SeedConstants.Tenants.AcmeCode, SeedConstants.Tenants.AcmeName, TenantStatus.Active),
			(SeedConstants.Tenants.TechStartCode, SeedConstants.Tenants.TechStartName, TenantStatus.Active),
			(SeedConstants.Tenants.GlobalCode, SeedConstants.Tenants.GlobalName, TenantStatus.Active)
		};

		var tenantCodes = tenantsData.Select(td => td.Code).ToList();
		var existingTenantCodesQuery =
			from t in dbContext.Tenant
			where tenantCodes.Contains(t.Code)
			select t.Code;
		var existingTenantCodes = await existingTenantCodesQuery.ToListAsync(cancellationToken);

		var newTenants = tenantsData
			.Where(td => !existingTenantCodes.Contains(td.Code))
			.Select(td => new Tenant {
				Code = td.Code,
				Name = td.Name,
				Status = td.Status,
				MaxUsers = AppEnvironment.Instance.DEFAULT_MAX_USERS_PER_TENANT
			})
			.ToList();

		if (newTenants.Count == 0) {
			this._Logger.LogInformation("Tenant seeding skipped; all tenants already exist.");
			return;
		}

		await SeederInsertOrIgnore.RunAsync(
			dbContext,
			async () => {
				await dbContext.Tenant.AddRangeAsync(newTenants, cancellationToken);
				await dbContext.SaveChangesAsync(cancellationToken);
			},
			() => {
				if (this._Logger.IsEnabled(LogLevel.Information)) {
					this._Logger.LogInformation("Seeded {Count} tenants.", newTenants.Count);
				}
			},
			SeederInsertOrIgnore.LogAndIgnore(
				ex => this._Logger.LogWarning(
					ex, "Duplicate tenants detected during seeding; skipping insert."
				)
			),
			cancellationToken
		);
	}
}
