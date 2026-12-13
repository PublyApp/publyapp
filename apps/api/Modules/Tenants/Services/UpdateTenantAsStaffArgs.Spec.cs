using FluentAssertions;

using PublyApp.Api.Lib;

using Xunit;

namespace PublyApp.Api.Modules.Tenants.Services;

/// <summary>Pins the empty-PATCH rule owned by <see cref="UpdateTenantAsStaffArgs"/>.</summary>
public sealed class UpdateTenantAsStaffArgsSpec {
	private static UpdateTenantAsStaffArgs _Empty() {
		return new UpdateTenantAsStaffArgs(
			Name: null,
			LogoUrl: PatchField<string?>.Absent(),
			MaxUsers: null,
			LegalName: PatchField<string?>.Absent(),
			Description: PatchField<string?>.Absent(),
			WebsiteUrl: PatchField<string?>.Absent(),
			BillingEmail: PatchField<string?>.Absent(),
			SupportEmail: PatchField<string?>.Absent(),
			DefaultLocale: PatchField<string?>.Absent(),
			Timezone: PatchField<string?>.Absent(),
			Notes: PatchField<string?>.Absent()
		);
	}

	[Fact]
	public void ItShouldHaveNoFieldWhenNothingWasSubmitted() {
		UpdateTenantAsStaffArgsSpec._Empty().HasAnyField.Should().BeFalse();
	}

	private static UpdateTenantAsStaffArgs _With(string field) {
		var set = PatchField<string?>.Set(null);
		var empty = UpdateTenantAsStaffArgsSpec._Empty();
		return field switch {
			"Name" => empty with { Name = "n" },
			"MaxUsers" => empty with { MaxUsers = 3 },
			"LogoUrl" => empty with { LogoUrl = set },
			"LegalName" => empty with { LegalName = set },
			"Description" => empty with { Description = set },
			"WebsiteUrl" => empty with { WebsiteUrl = set },
			"BillingEmail" => empty with { BillingEmail = set },
			"SupportEmail" => empty with { SupportEmail = set },
			"DefaultLocale" => empty with { DefaultLocale = set },
			"Timezone" => empty with { Timezone = set },
			"Notes" => empty with { Notes = set },
			_ => throw new ArgumentOutOfRangeException(nameof(field), field, null),
		};
	}

	[Theory]
	[InlineData("Name")]
	[InlineData("MaxUsers")]
	[InlineData("LogoUrl")]
	[InlineData("LegalName")]
	[InlineData("Description")]
	[InlineData("WebsiteUrl")]
	[InlineData("BillingEmail")]
	[InlineData("SupportEmail")]
	[InlineData("DefaultLocale")]
	[InlineData("Timezone")]
	[InlineData("Notes")]
	public void ItShouldHaveAFieldWhenOnlyThatOneWasSubmitted(string field) {
		UpdateTenantAsStaffArgsSpec._With(field).HasAnyField.Should()
			.BeTrue($"{field} alone is a submitted field");
	}
}
