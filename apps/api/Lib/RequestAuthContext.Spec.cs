using FluentAssertions;

using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Lib;

/// <summary>
/// Pins the two principal accessors added for #2255: a handler behind the permission filter
/// always has the scope's account, and the accessor is the single place that says so. The
/// thrown message names the middleware to add, because it is the only diagnosis a developer
/// gets from the generic 500 the exception handler maps every InvalidOperationException to.
/// </summary>
public sealed class RequestAuthContextSpec {
	private static RequestAuthContext _NewStaffContext() {
		var context = new RequestAuthContext {
			SessionToken = "session-token",
			UserId = Guid.NewGuid()
		};
		context.AccountStaff = UserAccount.CreateStaffAccount(context.UserId.Value);
		return context;
	}

	private static RequestAuthContext _NewTenantContext() {
		var context = new RequestAuthContext {
			SessionToken = "session-token",
			UserId = Guid.NewGuid()
		};
		context.AccountTenant = UserAccount.CreateTenantAccount(context.UserId.Value, Guid.NewGuid());
		return context;
	}

	[Fact]
	public void ItShouldReturnTheStaffAccountWhenOneIsInTheContext() {
		var context = RequestAuthContextSpec._NewStaffContext();

		UserAccount account = context.GetRequiredStaffAccount();

		account.Should().BeSameAs(context.AccountStaff);
	}

	[Fact]
	public void ItShouldThrowNamingThePermissionMiddlewareWhenTheStaffAccountIsAbsent() {
		var context = new RequestAuthContext();

		Action act = () => context.GetRequiredStaffAccount();

		act.Should()
			.Throw<InvalidOperationException>()
			.Which.Message.Should()
			.Be(
				"Staff account not found in auth context. "
				+ "Ensure the endpoint has .WithPermission() middleware."
			);
	}

	[Fact]
	public void ItShouldReturnTheTenantAccountWhenOneIsInTheContext() {
		var context = RequestAuthContextSpec._NewTenantContext();

		UserAccount account = context.GetRequiredTenantAccount();

		account.Should().BeSameAs(context.AccountTenant);
	}

	[Fact]
	public void ItShouldThrowNamingTheTenantPermissionMiddlewareWhenTheTenantAccountIsAbsent() {
		var context = new RequestAuthContext();

		Action act = () => context.GetRequiredTenantAccount();

		act.Should()
			.Throw<InvalidOperationException>()
			.Which.Message.Should()
			.Be(
				"Tenant account not found in auth context. "
				+ "Ensure the endpoint has .WithTenantPermission(...) middleware."
			);
	}

	[Theory]
	[InlineData("0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b")]
	[InlineData("0190A1B2-C3D4-7E5F-8A9B-0C1D2E3F4A5B")]
	[InlineData("{0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b}")]
	[InlineData("0190a1b2c3d47e5f8a9b0c1d2e3f4a5b")]
	[InlineData("00000000-0000-0000-0000-000000000000")]
	public void ItShouldParseTheTenantIdLikeGuidTryParseWould(string raw) {
		var context = new RequestAuthContext { TenantId = raw };

		context.GetRequiredTenantId().Should().Be(Guid.Parse(raw));
	}

	[Theory]
	[InlineData(null)]
	[InlineData("")]
	[InlineData("not-a-guid")]
	public void ItShouldThrowWhenTheTenantIdIsNotAGuid(string? raw) {
		var context = new RequestAuthContext { TenantId = raw };

		Action act = () => context.GetRequiredTenantId();

		act.Should().Throw<InvalidOperationException>().Which.Message.Should().Be("TenantId is not a GUID");
	}
}
