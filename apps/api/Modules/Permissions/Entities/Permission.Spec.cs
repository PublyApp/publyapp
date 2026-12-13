using FluentAssertions;

using PublyApp.Api.Lib;

using Xunit;

namespace PublyApp.Api.Modules.Permissions.Entities;

public sealed class PermissionSpec {
	private static Permission _DeclareSample() {
		return Permission.DeclareTenant(
			"posts",
			"view",
			en: ("View posts", "View posts and their content"),
			fr: ("Voir les publications", "Consulter les publications et leur contenu")
		);
	}

	[Fact]
	public void ItShouldBuildTheTenantKeyFromPrefixAndKey() {
		var permission = PermissionSpec._DeclareSample();

		permission.Key.Should()
			.Be("tenant.posts.view");
		permission.Scope.Should()
			.Be(PermissionScope.Tenant);
	}

	[Fact]
	public void ItShouldLowercaseTheComposedKey() {
		var permission = Permission.DeclareTenant(
			"Audit_Logs",
			"VIEW",
			en: ("Name", "Description"),
			fr: ("Nom", "Description")
		);

		permission.Key.Should()
			.Be("tenant.audit_logs.view");
	}

	[Fact]
	public void ItShouldStoreBothTranslationsByteForByte() {
		var permission = PermissionSpec._DeclareSample();

		permission.GetTranslation(SupportedLanguage.English)
			.Should()
			.Be(new PermissionTranslation {
				Name = "View posts",
				Description = "View posts and their content"
			});
		permission.GetTranslation(SupportedLanguage.French)
			.Should()
			.Be(new PermissionTranslation {
				Name = "Voir les publications",
				Description = "Consulter les publications et leur contenu"
			});
		permission.GetAllTranslations()
			.Should()
			.HaveCount(2);
	}

	[Theory]
	[InlineData("")]
	[InlineData("   ")]
	public void ItShouldRejectABlankPrefix(string prefix) {
		var act = () => Permission.DeclareTenant(
			prefix,
			"view",
			en: ("Name", "Description"),
			fr: ("Nom", "Description")
		);

		act.Should()
			.Throw<ArgumentException>()
			.WithParameterName(nameof(prefix));
	}

#pragma warning disable CS8625 // A null prefix is the runtime guard under test.
	[Fact]
	public void ItShouldRejectANullPrefix() {
		var act = () => Permission.DeclareTenant(
			null,
			"view",
			en: ("Name", "Description"),
			fr: ("Nom", "Description")
		);

		act.Should()
			.Throw<ArgumentException>()
			.WithParameterName("prefix");
	}
#pragma warning restore CS8625

	[Theory]
	[InlineData("")]
	[InlineData("   ")]
	public void ItShouldRejectABlankKey(string key) {
		var act = () => Permission.DeclareTenant(
			"posts",
			key,
			en: ("Name", "Description"),
			fr: ("Nom", "Description")
		);

		act.Should()
			.Throw<ArgumentException>()
			.WithParameterName(nameof(key));
	}

#pragma warning disable CS8625 // A null key is the runtime guard under test.
	[Fact]
	public void ItShouldRejectANullKey() {
		var act = () => Permission.DeclareTenant(
			"posts",
			null,
			en: ("Name", "Description"),
			fr: ("Nom", "Description")
		);

		act.Should()
			.Throw<ArgumentException>()
			.WithParameterName("key");
	}
#pragma warning restore CS8625

	private static Permission _DeclareStaffSample() {
		return Permission.DeclareStaff(
			"audit_logs",
			"view",
			en: ("View audit logs", "View the audit log history"),
			fr: ("Voir les journaux d'audit", "Consulter l'historique des journaux d'audit")
		);
	}

	[Fact]
	public void ItShouldBuildTheStaffKeyFromPrefixAndKey() {
		var permission = PermissionSpec._DeclareStaffSample();

		permission.Key.Should()
			.Be("staff.audit_logs.view");
		permission.Scope.Should()
			.Be(PermissionScope.Staff);
	}

	[Fact]
	public void ItShouldLowercaseTheComposedStaffKey() {
		var permission = Permission.DeclareStaff(
			"Audit_Logs",
			"VIEW",
			en: ("Name", "Description"),
			fr: ("Nom", "Description")
		);

		permission.Key.Should()
			.Be("staff.audit_logs.view");
	}

	[Fact]
	public void ItShouldStoreBothStaffTranslationsByteForByte() {
		var permission = PermissionSpec._DeclareStaffSample();

		permission.GetTranslation(SupportedLanguage.English)
			.Should()
			.Be(new PermissionTranslation {
				Name = "View audit logs",
				Description = "View the audit log history"
			});
		permission.GetTranslation(SupportedLanguage.French)
			.Should()
			.Be(new PermissionTranslation {
				Name = "Voir les journaux d'audit",
				Description = "Consulter l'historique des journaux d'audit"
			});
		permission.GetAllTranslations()
			.Should()
			.HaveCount(2);
	}

	[Theory]
	[InlineData("")]
	[InlineData("   ")]
	public void ItShouldRejectABlankStaffPrefix(string prefix) {
		var act = () => Permission.DeclareStaff(
			prefix,
			"view",
			en: ("Name", "Description"),
			fr: ("Nom", "Description")
		);

		act.Should()
			.Throw<ArgumentException>()
			.WithParameterName(nameof(prefix));
	}

#pragma warning disable CS8625 // A null prefix is the runtime guard under test.
	[Fact]
	public void ItShouldRejectANullStaffPrefix() {
		var act = () => Permission.DeclareStaff(
			null,
			"view",
			en: ("Name", "Description"),
			fr: ("Nom", "Description")
		);

		act.Should()
			.Throw<ArgumentException>()
			.WithParameterName("prefix");
	}
#pragma warning restore CS8625

	[Theory]
	[InlineData("")]
	[InlineData("   ")]
	public void ItShouldRejectABlankStaffKey(string key) {
		var act = () => Permission.DeclareStaff(
			"audit_logs",
			key,
			en: ("Name", "Description"),
			fr: ("Nom", "Description")
		);

		act.Should()
			.Throw<ArgumentException>()
			.WithParameterName(nameof(key));
	}

#pragma warning disable CS8625 // A null key is the runtime guard under test.
	[Fact]
	public void ItShouldRejectANullStaffKey() {
		var act = () => Permission.DeclareStaff(
			"audit_logs",
			null,
			en: ("Name", "Description"),
			fr: ("Nom", "Description")
		);

		act.Should()
			.Throw<ArgumentException>()
			.WithParameterName("key");
	}
#pragma warning restore CS8625
}
