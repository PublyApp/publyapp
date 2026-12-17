using FluentAssertions;

using PublyApp.Api.Lib;

using Xunit;

namespace PublyApp.Api.Modules.Roles.Services;

/// <summary>Pins the old/new diff owned by <see cref="TenantRoleAuditData"/>.</summary>
public sealed class TenantRoleAuditDataSpec {
	private static readonly TenantRoleAuditData _Previous = new(
		Guid.NewGuid(), "Editor", "desc", false, "pen", "blue"
	);

	private static UpdateTenantRoleArgs _Args(
		PatchField<string?> name = default,
		PatchField<string?> description = default,
		PatchField<string?> icon = default,
		PatchField<string?> tone = default
	) {
		return new UpdateTenantRoleArgs(Guid.NewGuid(), Guid.NewGuid(), name, description, icon, tone);
	}

	private static TenantRoleItem _Updated(string name, string? description, string? icon, string? tone) {
		return new TenantRoleItem { Name = name, Description = description, Icon = icon, Tone = tone };
	}

	[Fact]
	public void ItShouldReportNothingWhenNoFieldWasSubmitted() {
		var changed = TenantRoleAuditDataSpec._Previous.ChangedFields(
			TenantRoleAuditDataSpec._Updated("Other", "x", "y", "z"),
			TenantRoleAuditDataSpec._Args()
		);

		changed.Should().BeEmpty();
	}

	[Fact]
	public void ItShouldIgnoreASubmittedFieldWhoseValueDidNotChange() {
		var changed = TenantRoleAuditDataSpec._Previous.ChangedFields(
			TenantRoleAuditDataSpec._Updated("Editor", "desc", "pen", "blue"),
			TenantRoleAuditDataSpec._Args(name: PatchField<string?>.Set("Editor"))
		);

		changed.Should().BeEmpty();
	}

	[Fact]
	public void ItShouldReportOldAndNewInKeyOrder() {
		var changed = TenantRoleAuditDataSpec._Previous.ChangedFields(
			TenantRoleAuditDataSpec._Updated("Writer", null, "pen", "red"),
			TenantRoleAuditDataSpec._Args(
				name: PatchField<string?>.Set("Writer"),
				description: PatchField<string?>.Set(null),
				icon: PatchField<string?>.Set("pen"),
				tone: PatchField<string?>.Set("red")
			)
		);

		changed.Keys.Should().Equal("name", "description", "tone");
		changed["name"].Should().BeEquivalentTo(new { Old = "Editor", New = "Writer" });
		changed["description"].Should().BeEquivalentTo(new { Old = "desc", New = (string?)null });
	}
}
