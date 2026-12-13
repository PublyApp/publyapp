using System.Reflection;

using FluentAssertions;

using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Metadata;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Auth.Entities;
using PublyApp.Api.Modules.Invitations.Entities;
using PublyApp.Api.Modules.Jobs.Entities;
using PublyApp.Api.Modules.Messaging.Entities;
using PublyApp.Api.Modules.Permissions.Entities;
using PublyApp.Api.Modules.Projects.Entities;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.SystemNotices.Entities;
using PublyApp.Api.Modules.Tenants.Entities;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Lib.Architecture;

/// <summary>
/// Guards the assembly-discovered <c>IEntityTypeConfiguration&lt;T&gt;</c> convention.
/// <c>ApplyConfigurationsFromAssembly</c> only instantiates types that are non-abstract,
/// not open generic, and that expose an instance parameterless constructor — every other
/// configuration type is skipped silently, no error, no warning, and its entity quietly
/// falls back to convention defaults. That is the failure mode this guard exists for.
/// </summary>
public sealed class EntityConfigurationConventionSpec {
	static EntityConfigurationConventionSpec() {
		AppEnvironment.Initialize();
	}

	private static readonly Type _EntityConfigurationInterface = typeof(IEntityTypeConfiguration<>);

	[Fact]
	public void ItShouldRejectConfigurationTypesThatAssemblyDiscoveryCannotInstantiate() {
		// ApplyConfigurationsFromAssembly silently skips any IEntityTypeConfiguration<T>
		// it cannot instantiate (abstract, open generic, or missing an instance
		// parameterless constructor) — no error, no warning. Reflection is the only place
		// that condition can be asserted up front, so scan the same assembly the discovery
		// call scans (typeof(AppDbContext).Assembly) with the same filters EF Core uses.
		var configurationTypes = typeof(AppDbContext).Assembly
			.DefinedTypes
			.Where(type => type.GetInterfaces().Any(EntityConfigurationConventionSpec._IsEntityConfigurationInterface))
			.ToList();

		_ = configurationTypes.Should().NotBeEmpty(
			"the API assembly must contain IEntityTypeConfiguration<T> types to scan; "
			+ "an empty scan would make this guard vacuous."
		);

		var offenders = configurationTypes
			.Where(type => !EntityConfigurationConventionSpec._CanBeInstantiatedByAssemblyDiscovery(type))
			.Select(EntityConfigurationConventionSpec._DescribeSkipReason)
			.ToList();

		_ = offenders.Should().BeEmpty(
			"every IEntityTypeConfiguration<T> in the API assembly must be instantiable by "
			+ "ApplyConfigurationsFromAssembly, otherwise its entity silently reverts to "
			+ "convention defaults:\n" + string.Join("\n", offenders)
		);
	}

	[Fact]
	public void ItShouldCoverEveryDbSetEntityExactlyOnce() {
		var configurationTypes = typeof(AppDbContext).Assembly
			.DefinedTypes
			.Where(type => type.GetInterfaces().Any(EntityConfigurationConventionSpec._IsEntityConfigurationInterface))
			.ToList();

		var configuredEntityTypes = configurationTypes
			.SelectMany(type => type.GetInterfaces()
				.Where(EntityConfigurationConventionSpec._IsEntityConfigurationInterface)
				.Select(configurationInterface => configurationInterface.GenericTypeArguments[0]))
			.ToList();

		// The name promises "exactly once", and the model depends on it: EF Core 10 applies
		// multiple configurations for one entity (it does not error), in alphabetical
		// FullName order, so a second configuration is a silent override rather than a
		// build failure. A HashSet here would collapse the duplicates and blind this guard.
		var duplicateConfigurations = configuredEntityTypes
			.GroupBy(entityType => entityType)
			.Where(group => group.Count() != 1)
			.Select(group => $"{group.Key.Name} ({group.Count()} configurations)")
			.OrderBy(description => description, StringComparer.Ordinal)
			.ToList();
		_ = duplicateConfigurations.Should().BeEmpty(
			"each DbSet entity must be covered by exactly one IEntityTypeConfiguration<T>; "
			+ "a second configuration is applied by EF in alphabetical FullName order and "
			+ "silently overrides the first:\n" + string.Join("\n", duplicateConfigurations)
		);

		var configuredEntityTypeSet = configuredEntityTypes.ToHashSet();

		var dbSetEntityTypes = typeof(AppDbContext)
			.GetProperties(BindingFlags.Public | BindingFlags.Instance)
			.Where(property => property.PropertyType.IsGenericType)
			.Where(property => property.PropertyType.GetGenericTypeDefinition() == typeof(DbSet<>))
			.Select(property => property.PropertyType.GetGenericArguments()[0])
			.ToHashSet();

		_ = dbSetEntityTypes.Should().NotBeEmpty(
			"the DbSet scan must find entities; an empty scan would make this guard vacuous."
		);

		// No orphaned configuration: every configured entity type must be a DbSet entity.
		var orphanedConfigurations = configuredEntityTypeSet
			.Except(dbSetEntityTypes)
			.Select(entityType => entityType.Name)
			.OrderBy(name => name, StringComparer.Ordinal)
			.ToList();
		_ = orphanedConfigurations.Should().BeEmpty(
			"no IEntityTypeConfiguration<T> may target an entity that is not a DbSet on "
			+ "AppDbContext (orphaned configuration): " + string.Join(", ", orphanedConfigurations)
		);

		// No missing configuration: every DbSet entity must be covered by a configuration
		// class, with no exemption (#2690: mapping never lives in attributes on the entity).
		var uncoveredDbSetEntities = dbSetEntityTypes
			.Except(configuredEntityTypeSet)
			.Select(entityType => entityType.Name)
			.OrderBy(name => name, StringComparer.Ordinal)
			.ToList();
		_ = uncoveredDbSetEntities.Should().BeEmpty(
			"every DbSet entity on AppDbContext must be covered by an IEntityTypeConfiguration<T>. "
			+ "Uncovered entities: " + string.Join(", ", uncoveredDbSetEntities)
		);
	}

	[Fact]
	public void ItShouldApplyDistinctiveConfigurationMetadataToEveryEntity() {
		// Read the built EF model rather than source text. Each entity is expected to carry
		// one piece of metadata whose only possible origin is its configuration (check
		// constraint, explicit primary-key name, composite junction key, or column default).
		// This proves Configure actually ran with its real content, not just that a class
		// exists. The expectations below are each reflected in the committed
		// AppDbContextModelSnapshot, so those expectations cannot drift from it while this
		// passes — but this test never opens the snapshot, and it asserts a hand-listed
		// subset rather than the whole model. A mapping it does not name (an inline
		// modelBuilder.Entity<T>().ToTable(...) override, say) can still drift the model
		// away from the snapshot with every assertion here green. Comparing the full model
		// to the snapshot is a separate, still-missing check tracked by #1067; nothing in
		// this file substitutes for it.
		//
		// The design-time model is the full model that migrations and the model snapshot
		// are generated from; the read-optimized model the runtime hands out via
		// DbContext.Model omits relational metadata such as check constraints.
		var options = new DbContextOptionsBuilder<AppDbContext>()
			.UseNpgsql("Host=localhost;Database=entity_configuration_guard")
			.Options;

		using var dbContext = new AppDbContext(options);
		var model = dbContext.GetService<IDesignTimeModel>().Model;

		var failures = new List<string>();
		EntityConfigurationConventionSpec._AssertCheckConstraint(model, typeof(Tenant), "CK_Tenant_Status", failures);
		EntityConfigurationConventionSpec._AssertCheckConstraint(model, typeof(User), "CK_User_Status", failures);
		EntityConfigurationConventionSpec._AssertCheckConstraint(model, typeof(UserAccount), "CK_UserAccount_Status", failures);
		EntityConfigurationConventionSpec._AssertCheckConstraint(model, typeof(Project), "CK_Project_Status", failures);
		EntityConfigurationConventionSpec._AssertCheckConstraint(model, typeof(Role), "CK_Role_Tenant_Constraints", failures);
		EntityConfigurationConventionSpec._AssertCheckConstraint(model, typeof(Permission), "CK_Permission_Staff_Key_Prefix", failures);
		EntityConfigurationConventionSpec._AssertCheckConstraint(model, typeof(Invitation), "CK_Invitation_Status", failures);

		EntityConfigurationConventionSpec._AssertPrimaryKeyName(model, typeof(JobQueueItem), "pk_job_queue", failures);
		EntityConfigurationConventionSpec._AssertPrimaryKeyName(model, typeof(JobDeadLetter), "pk_job_dead_letter", failures);
		EntityConfigurationConventionSpec._AssertPrimaryKeyName(model, typeof(SystemJobDefinition), "pk_system_job_definitions", failures);
		EntityConfigurationConventionSpec._AssertPrimaryKeyName(model, typeof(EmailLog), "pk_email_log", failures);
		EntityConfigurationConventionSpec._AssertPrimaryKeyName(model, typeof(EmailPreparedSend), "pk_email_prepared_sends", failures);

		EntityConfigurationConventionSpec._AssertCompositePrimaryKey(
			model, typeof(UserAccountRole), ["UserAccountId", "RoleId"], failures
		);
		EntityConfigurationConventionSpec._AssertCompositePrimaryKey(
			model, typeof(RolePermission), ["RoleId", "PermissionKey"], failures
		);
		EntityConfigurationConventionSpec._AssertCompositePrimaryKey(
			model, typeof(InvitationRole), ["InvitationId", "RoleId"], failures
		);
		EntityConfigurationConventionSpec._AssertCompositePrimaryKey(
			model, typeof(SystemJobOccurrence), ["JobKey", "ScheduledFireAt"], failures
		);

		EntityConfigurationConventionSpec._AssertTableName(model, typeof(SystemNotice), "system_notices", failures);

		EntityConfigurationConventionSpec._AssertPropertyDefaultSql(model, typeof(Session), "Id", "uuidv7()", failures);

		_ = failures.Should().BeEmpty(
			"the built EF model must carry each entity's configured metadata; "
			+ "a missing item means the configuration is not being applied:\n"
			+ string.Join("\n", failures)
		);
	}

	private static bool _IsEntityConfigurationInterface(Type candidate) {
		return candidate.IsGenericType
			&& candidate.GetGenericTypeDefinition() == EntityConfigurationConventionSpec._EntityConfigurationInterface;
	}

	private static bool _CanBeInstantiatedByAssemblyDiscovery(TypeInfo type) {
		// Mirrors EF Core's ApplyConfigurationsFromAssembly exactly: GetConstructibleTypes
		// filters IsAbstract and IsGenericTypeDefinition, and instantiation requires an
		// instance parameterless constructor (public or non-public — EF uses
		// Activator.CreateInstance(type, nonPublic: true)).
		if (type.IsAbstract) {
			return false;
		}

		if (type.IsGenericTypeDefinition) {
			return false;
		}

		return type.GetConstructor(
			BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance,
			Type.EmptyTypes
		) is not null;
	}

	private static string _DescribeSkipReason(TypeInfo type) {
		if (type.IsAbstract) {
			return $"- {type.FullName}: is abstract, so ApplyConfigurationsFromAssembly will skip it";
		}

		if (type.IsGenericTypeDefinition) {
			return $"- {type.FullName}: is an open generic type, so ApplyConfigurationsFromAssembly will skip it";
		}

		return $"- {type.FullName}: has no instance parameterless constructor, so "
			+ "ApplyConfigurationsFromAssembly will silently skip it (a configuration that "
			+ "grows a constructor dependency stops being applied)";
	}

	private static void _AssertCheckConstraint(
		IModel model,
		Type entityType,
		string constraintName,
		List<string> failures
	) {
		var entity = model.FindEntityType(entityType);
		if (entity is null || entity.GetCheckConstraints()
			.All(constraint => constraint.Name != constraintName)) {
			failures.Add(
				$"{entityType.Name}: expected check constraint {constraintName} to be present"
			);
		}
	}

	private static void _AssertPrimaryKeyName(
		IModel model,
		Type entityType,
		string keyName,
		List<string> failures
	) {
		var entity = model.FindEntityType(entityType);
		if (entity is null || entity.FindPrimaryKey()?.GetName() != keyName) {
			failures.Add($"{entityType.Name}: expected primary key to be named {keyName}");
		}
	}

	private static void _AssertCompositePrimaryKey(
		IModel model,
		Type entityType,
		string[] expectedKeyProperties,
		List<string> failures
	) {
		var entity = model.FindEntityType(entityType);
		var actualKeyProperties = entity?.FindPrimaryKey()
			?.Properties.Select(property => property.Name)
			.ToArray();
		if (!expectedKeyProperties.SequenceEqual(actualKeyProperties ?? [])) {
			failures.Add(
				$"{entityType.Name}: expected composite primary key "
				+ $"[{string.Join(", ", expectedKeyProperties)}] but found "
				+ $"[{string.Join(", ", actualKeyProperties ?? [])}]"
			);
		}
	}

	private static void _AssertPropertyDefaultSql(
		IModel model,
		Type entityType,
		string propertyName,
		string expectedDefaultSql,
		List<string> failures
	) {
		var entity = model.FindEntityType(entityType);
		if (entity is null
			|| entity.FindProperty(propertyName)?.GetDefaultValueSql() != expectedDefaultSql) {
			failures.Add(
				$"{entityType.Name}: expected property {propertyName} to default to "
				+ $"{expectedDefaultSql}"
			);
		}
	}

	private static void _AssertTableName(IModel model, Type entityType, string expectedTableName, List<string> failures) {
		var entity = model.FindEntityType(entityType);
		if (entity is null || entity.GetTableName() != expectedTableName) {
			failures.Add($"{entityType.Name}: expected table {expectedTableName}");
		}
	}
}
