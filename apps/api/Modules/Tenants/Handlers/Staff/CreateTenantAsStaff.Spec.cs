
using System.Globalization;
using System.Net;
using System.Reflection;
using System.Text;
using System.Text.Json;

using FluentAssertions;

using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Lib.Testing.Fixtures;
using PublyApp.Api.Lib.Testing.Helpers;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Entities;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Roles.Entities;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Tenants.Audit;
using PublyApp.Api.Modules.Tenants.Services;
using PublyApp.Api.Modules.Tenants.Validation;
using PublyApp.Api.Modules.Users.Entities;

using Xunit;

namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

public sealed class CreateTenantAsStaffSpec
	: IClassFixture<ApiFixture> {
	private readonly ApiFixture _Fixture;
	private readonly HttpClient _Http;
	private readonly TestAuthClient _AuthClient;

	public CreateTenantAsStaffSpec(ApiFixture fixture) {
		this._Fixture = fixture;
		this._Http = fixture.HttpClient;
		this._AuthClient = new TestAuthClient(this._Http);
	}

	// Email-observing coverage for tenant creation (pending state, default role,
	// invitations, and the outbox->dispatcher->MemoryEmailAdapter path) lives in the sibling
	// CreateTenantAsStaffEmailSpec, which owns an exclusive ApiFixture per test method —
	// see that file's header comment for why.

	[Fact]
	public async Task
	ItShouldAcceptCustomCodeAndPersistItLowercase() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantName =
			$"Tenant Custom Code {Guid.NewGuid():N}";
		var customCode = $"custom-code-{Guid.NewGuid():N}"[..30];

		var created = await this._CreateTenantSuccessfullyAsync(
			token,
			new {
				name = tenantName,
				maxUsers = 3,
				code = customCode,
				initialUsers = new[] {
					new {
						email = $"tenant-custom-code-{Guid.NewGuid():N}@example.com",
						role = "owner",
					},
				},
			}
		);

		await using var db = this._Fixture.OpenDb();

		var tenant = await db.Context.Tenant
			.Where(t => t.Id == created.Id)
			.SingleAsync();
		tenant.Code.Should().Be(customCode.ToLowerInvariant());
	}

	// The creation is a staff action on a brand-new tenant: the actor is the
	// signed-in staff account, the target is the tenant it just created, and the
	// entry names that tenant and nothing else. A refused creation writes nothing.
	[Fact]
	public async Task
	ItShouldAuditTheCreationWithoutWritingWhenItIsRefused() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var staffUserId =
			await AuditLogTestHelper.GetUserIdByEmailAsync(
				this._Fixture.Factory,
				TestConstants.StaffAdminEmail
			);
		var tenantName =
			$"Tenant Audited {Guid.NewGuid():N}";
		var code = $"audit-dup-{Guid.NewGuid():N}"[..25];

		var startedAt = DateTime.UtcNow;
		var created = await this._CreateTenantSuccessfullyAsync(
			token,
			new {
				name = tenantName,
				maxUsers = 3,
				code,
				initialUsers = new[] {
					new {
						email = $"tenant-audited-{Guid.NewGuid():N}@example.com",
						role = "owner",
					},
				},
			}
		);

		var rows = await this._GetAuditRowsAsync(
			TenantAuditActions.Tenant.Created,
			startedAt
		);
		rows.Should().ContainSingle();

		var auditLog = rows[0];
		auditLog.UserId.Should().Be(staffUserId);
		auditLog.TargetId.Should().Be(created.Id);
		auditLog.Details.Should().NotBeNull();
		if (auditLog.Details is null) {
			throw new InvalidOperationException(
				"Tenant creation audit log details were empty."
			);
		}

		using var document = JsonDocument.Parse(auditLog.Details);
		document.RootElement.GetProperty("TenantName").GetString()
			.Should().Be(tenantName);

		// A taken code is refused before any tenant exists: still one entry.
		using var response = await this._Http.SendAsync(
			CreateTenantAsStaffSpec._CreateTenantRequest(
				token,
				new {
					name = $"Tenant Audit Dup {Guid.NewGuid():N}",
					maxUsers = 3,
					code,
					initialUsers = new[] {
						new {
							email = $"tenant-audit-dup-{Guid.NewGuid():N}@example.com",
							role = "owner",
						},
					},
				}
			)
		);

		response.StatusCode.Should()
			.Be(HttpStatusCode.UnprocessableEntity);
		(await this._GetAuditRowsAsync(
			TenantAuditActions.Tenant.Created,
			startedAt
		)).Should().ContainSingle();
	}

	[Theory]
	[InlineData("{0}")]
	[InlineData(" {0} ")]
	public async Task ItShouldRefuseAnInitialUserWhoHasAStaffAccountAndCreateNothing(string shape) {
		var token = await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantName = $"Tenant Staff Invitee {Guid.NewGuid():N}";
		var ownerEmail = $"tenant-owner-{Guid.NewGuid():N}@example.com";
		var staffEmail = string.Format(CultureInfo.InvariantCulture, shape, TestConstants.StaffUserEmail);

		using var response = await this._Http.SendAsync(
			CreateTenantAsStaffSpec._CreateTenantRequest(
				token,
				new {
					name = tenantName,
					maxUsers = 3,
					initialUsers = new[] {
						new { email = ownerEmail, role = "owner" },
						new { email = staffEmail, role = "member" },
					},
				}
			)
		);

		response.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
		var problem = await response.Content.ReadFromJsonAsync<ValidationProblemDetails>();
		Assert.NotNull(problem);
		problem.TranslationKey.Should().Be(ResponseKeys.UserHasStaffAccount.Value);
		problem.Errors.Should().ContainKey(TestConstants.StaffUserEmail).And.HaveCount(1);
		await using var db = this._Fixture.OpenDb();
		(await db.Context.Tenant.AnyAsync(t => t.Name == tenantName)).Should().BeFalse();
		(await db.Context.Invitation.AnyAsync(i => i.Email == ownerEmail)).Should().BeFalse();
	}

	[Theory]
	[InlineData("AB")]
	[InlineData("Has-Upper-Case")]
	[InlineData("has spaces")]
	[InlineData("-leading-hyphen")]
	[InlineData("trailing-hyphen-")]
	[InlineData("has_underscore")]
	public async Task
	ItShouldReturnUnprocessableEntityForInvalidCodeShapes(
		string invalidCode
	) {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		using var response = await this._Http.SendAsync(
			CreateTenantAsStaffSpec._CreateTenantRequest(
				token,
				new {
					name = $"Tenant Invalid Code {Guid.NewGuid():N}",
					maxUsers = 3,
					code = invalidCode,
					initialUsers = new[] {
						new {
							email = $"tenant-invalid-code-{Guid.NewGuid():N}@example.com",
							role = "owner",
						},
					},
				}
			)
		);

		await CreateTenantAsStaffSpec._AssertValidationProblemAsync(response, "Code");
	}

	[Fact]
	public async Task
	ItShouldReturnUnprocessableEntityWhenCodeIsDuplicate() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var duplicateCode = $"dup-code-{Guid.NewGuid():N}"[..25];

		await this._CreateTenantSuccessfullyAsync(
			token,
			new {
				name = $"Tenant Duplicate Code First {Guid.NewGuid():N}",
				maxUsers = 3,
				code = duplicateCode,
				initialUsers = new[] {
					new {
						email = $"tenant-dup-code-first-{Guid.NewGuid():N}@example.com",
						role = "owner",
					},
				},
			}
		);

		using var response = await this._Http.SendAsync(
			CreateTenantAsStaffSpec._CreateTenantRequest(
				token,
				new {
					name = $"Tenant Duplicate Code Second {Guid.NewGuid():N}",
					maxUsers = 3,
					code = duplicateCode,
					initialUsers = new[] {
						new {
							email = $"tenant-dup-code-second-{Guid.NewGuid():N}@example.com",
							role = "owner",
						},
					},
				}
			)
		);

		response.StatusCode.Should()
			.Be(HttpStatusCode.UnprocessableEntity);

		var problem = await response.Content
			.ReadFromJsonAsync<ValidationProblemDetails>();
		problem.Should().NotBeNull();
		Assert.NotNull(problem);
		problem.TranslationKey.Should()
			.Be(ResponseKeys.CodeAlreadyTaken.Value);
		problem.Errors.Keys.Should().Contain("code");
	}

	[Fact]
	public async Task
	ItShouldSkipDefaultRoleWhenSeedDefaultRoleIsFalse() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantName =
			$"Tenant No Default Role {Guid.NewGuid():N}";
		var userEmail =
			$"tenant-no-role-user-{Guid.NewGuid():N}@example.com";

		var created = await this._CreateTenantSuccessfullyAsync(
			token,
			new {
				name = tenantName,
				maxUsers = 3,
				seedDefaultRole = false,
				initialUsers = new[] {
					new {
						email = $"tenant-no-role-admin-{Guid.NewGuid():N}@example.com",
						role = "owner",
					},
					new {
						email = userEmail,
						role = "member",
					},
				},
			}
		);

		await using var db = this._Fixture.OpenDb();

		var nonFullAccessRoleCount = await db.Context.Role
			.Where(p =>
				p.TenantId == created.Id
				&& p.Scope == RoleScope.Tenant
				&& !p.IsFullAccess
			)
			.CountAsync();
		nonFullAccessRoleCount.Should().Be(0);

		var ownerRoleCount = await FullAccessRoleQueries
			.FullAccessRoles(db.Context)
			.CountAsync(p => p.TenantId == created.Id);
		ownerRoleCount.Should().Be(1);

		var userInvitation = await db.Context.Invitation
			.Where(invitation =>
				invitation.TenantId == created.Id
				&& invitation.Email == userEmail
			)
			.Include(invitation => invitation.InvitationRoles)
			.SingleAsync();
		userInvitation.InvitationRoles.Should().BeEmpty();
	}

	[Fact]
	public async Task
	ItShouldPersistOrganizationProfileFieldsWhenProvided() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantName =
			$"Tenant Create Org Fields {Guid.NewGuid():N}";

		var created = await this._CreateTenantSuccessfullyAsync(
			token,
			new {
				name = tenantName,
				maxUsers = 3,
				logoUrl = "https://cdn.example.com/logo.png",
				legalName = "Acme Legal Name LLC",
				description = "A short org description",
				websiteUrl = "https://example.com",
				billingEmail = "billing@example.com",
				supportEmail = "support@example.com",
				defaultLocale = "fr",
				timezone = "Europe/Paris",
				notes = "staff-only note",
				initialUsers = new[] {
					new {
						email = $"tenant-create-org-{Guid.NewGuid():N}@example.com",
						role = "owner",
					},
				},
			}
		);

		await using var db = this._Fixture.OpenDb();

		var tenant = await db.Context.Tenant
			.Where(t => t.Id == created.Id)
			.SingleAsync();

		tenant.LogoUrl.Should().Be("https://cdn.example.com/logo.png");
		tenant.LegalName.Should().Be("Acme Legal Name LLC");
		tenant.Description.Should().Be("A short org description");
		tenant.WebsiteUrl.Should().Be("https://example.com");
		tenant.BillingEmail.Should().Be("billing@example.com");
		tenant.SupportEmail.Should().Be("support@example.com");
		tenant.DefaultLocale.Should().Be("fr");
		tenant.Timezone.Should().Be("Europe/Paris");
		tenant.Notes.Should().Be("staff-only note");
	}

	[Fact]
	public async Task
	ItShouldPersistNullOrganizationProfileFieldsWhenAbsent() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantName =
			$"Tenant Create Org Fields Absent {Guid.NewGuid():N}";

		var created = await this._CreateTenantSuccessfullyAsync(
			token,
			new {
				name = tenantName,
				maxUsers = 3,
				initialUsers = new[] {
					new {
						email = $"tenant-create-org-absent-{Guid.NewGuid():N}@example.com",
						role = "owner",
					},
				},
			}
		);

		await using var db = this._Fixture.OpenDb();

		var tenant = await db.Context.Tenant
			.Where(t => t.Id == created.Id)
			.SingleAsync();

		tenant.LogoUrl.Should().BeNull();
		tenant.LegalName.Should().BeNull();
		tenant.Description.Should().BeNull();
		tenant.WebsiteUrl.Should().BeNull();
		tenant.BillingEmail.Should().BeNull();
		tenant.SupportEmail.Should().BeNull();
		tenant.DefaultLocale.Should().BeNull();
		tenant.Timezone.Should().BeNull();
		tenant.Notes.Should().BeNull();
		tenant.LastActivityAt.Should().BeNull();
	}

	[Fact]
	public async Task
	ItShouldStoreWhitespaceOnlyLegalNameAsNullNotAsAnEmptyishString() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantName =
			$"Tenant Create Org Fields Whitespace {Guid.NewGuid():N}";

		var created = await this._CreateTenantSuccessfullyAsync(
			token,
			new {
				name = tenantName,
				maxUsers = 3,
				legalName = "  ",
				initialUsers = new[] {
					new {
						email = $"tenant-create-org-whitespace-{Guid.NewGuid():N}@example.com",
						role = "owner",
					},
				},
			}
		);

		await using var db = this._Fixture.OpenDb();

		var tenant = await db.Context.Tenant
			.Where(t => t.Id == created.Id)
			.SingleAsync();

		// A whitespace-only value must collapse to the SAME "cleared" representation
		// as an omitted field — never a second, undocumented "empty" representation.
		tenant.LegalName.Should().BeNull();
	}

	[Fact]
	public async Task
	ItShouldReturnUnprocessableEntityWhenLogoUrlIsWrongType() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var body = $$"""
			{
				"name": "Tenant Create Logo Url Invalid {{Guid.NewGuid():N}}",
				"maxUsers": 3,
				"logoUrl": 123,
				"initialUsers": [
					{ "email": "admin@example.com", "role": "owner" }
				]
			}
			""";

		using var response = await this._Http.SendAsync(
			CreateTenantAsStaffSpec._CreateTenantRequest(token, body)
		);

		await CreateTenantAsStaffSpec._AssertValidationProblemAsync(response, "LogoUrl");
	}

	[Theory]
	[InlineData("javascript:alert(document.cookie)")]
	[InlineData("data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==")]
	[InlineData("not-a-url-or-served-upload-path")]
	public async Task
	ItShouldReturnUnprocessableEntityWhenLogoUrlIsNotAServedUploadPathOrHttpUrl(
		string logoUrl
	) {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var body = new {
			name = $"Tenant Create Logo Url Unsafe {Guid.NewGuid():N}",
			maxUsers = 3,
			logoUrl,
			initialUsers = new[] {
				new { email = "admin@example.com", role = "owner" }
			}
		};

		using var response = await this._Http.SendAsync(
			CreateTenantAsStaffSpec._CreateTenantRequest(token, body)
		);

		await CreateTenantAsStaffSpec._AssertValidationProblemAsync(response, "LogoUrl");
	}

	[Fact]
	public async Task
	ItShouldReturnUnprocessableEntityWhenLogoUrlExceedsMaxLength() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var oversizedLogoUrl =
			"https://cdn.example.com/" + new string('a', 2048) + ".png";

		var body = new {
			name = $"Tenant Create Logo Url Too Long {Guid.NewGuid():N}",
			maxUsers = 3,
			logoUrl = oversizedLogoUrl,
			initialUsers = new[] {
				new { email = "admin@example.com", role = "owner" }
			}
		};

		using var response = await this._Http.SendAsync(
			CreateTenantAsStaffSpec._CreateTenantRequest(token, body)
		);

		await CreateTenantAsStaffSpec._AssertValidationProblemAsync(response, "LogoUrl");
	}

	[Fact]
	public async Task
	ItShouldReturnUnprocessableEntityWhenNameExceedsMaxLength() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var body = new {
			name = new string('a', TenantValidationRules.NameMaxLength + 1),
			maxUsers = 3,
			initialUsers = new[] {
				new { email = "admin@example.com", role = "owner" }
			}
		};

		using var response = await this._Http.SendAsync(
			CreateTenantAsStaffSpec._CreateTenantRequest(token, body)
		);

		await CreateTenantAsStaffSpec._AssertValidationProblemAsync(response, "Name");
	}

	[Fact]
	public async Task
	ItShouldCreateTenantWhenNameIsExactlyAtMaxLength() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		// Prefixed with a unique marker (well under the limit) so the name stays
		// unique across test runs while the total length still lands exactly at
		// NameMaxLength.
		var prefix = $"Tenant Exact {Guid.NewGuid():N} ";
		var name = prefix + new string(
			'a', TenantValidationRules.NameMaxLength - prefix.Length
		);
		name.Length.Should().Be(TenantValidationRules.NameMaxLength);

		var created = await this._CreateTenantSuccessfullyAsync(
			token,
			new {
				name,
				maxUsers = 3,
				initialUsers = new[] {
					new {
						email = $"tenant-name-exact-{Guid.NewGuid():N}@example.com",
						role = "owner"
					}
				}
			}
		);

		created.Name.Should().Be(name);
	}

	[Fact]
	public async Task
	ItShouldReturnUnprocessableEntityWhenWebsiteUrlExceedsMaxLength() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var oversizedWebsiteUrl =
			"https://example.com/" + new string('a', TenantValidationRules.WebsiteUrlMaxLength);

		var body = new {
			name = $"Tenant Create WebsiteUrl Too Long {Guid.NewGuid():N}",
			maxUsers = 3,
			websiteUrl = oversizedWebsiteUrl,
			initialUsers = new[] {
				new { email = "admin@example.com", role = "owner" }
			}
		};

		using var response = await this._Http.SendAsync(
			CreateTenantAsStaffSpec._CreateTenantRequest(token, body)
		);

		await CreateTenantAsStaffSpec._AssertValidationProblemAsync(response, "WebsiteUrl");
	}

	[Theory]
	[InlineData("billingEmail", "not-an-email")]
	[InlineData("supportEmail", "not-an-email")]
	[InlineData("websiteUrl", "not-a-url")]
	[InlineData("defaultLocale", "de")]
	[InlineData("defaultLocale", "FR")]
	[InlineData("defaultLocale", "En")]
	[InlineData("timezone", "Not/A_Real_Zone")]
	public async Task
	ItShouldReturnUnprocessableEntityForInvalidOrganizationFieldValues(
		string field,
		string invalidValue
) {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		var body = $$"""
			{
				"name": "Tenant Create Org Invalid {{Guid.NewGuid():N}}",
				"maxUsers": 3,
				"{{field}}": "{{invalidValue}}",
				"initialUsers": [
					{ "email": "admin@example.com", "role": "owner" }
				]
			}
			""";

		using var response = await this._Http.SendAsync(
			CreateTenantAsStaffSpec._CreateTenantRequest(token, body)
		);

		await CreateTenantAsStaffSpec._AssertValidationProblemAsync(response, field.Length > 0
			? char.ToUpperInvariant(field[0]) + field[1..]
			: field);
	}

	[Theory]
	[InlineData("legalName", 257)]
	[InlineData("description", 1025)]
	[InlineData("notes", 4001)]
	public async Task
	ItShouldReturnUnprocessableEntityWhenOrganizationFieldExceedsMaxLength(
		string field,
		int length
	) {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var value = new string('a', length);

		var body = $$"""
			{
				"name": "Tenant Create Org Too Long {{Guid.NewGuid():N}}",
				"maxUsers": 3,
				"{{field}}": "{{value}}",
				"initialUsers": [
					{ "email": "admin@example.com", "role": "owner" }
				]
			}
			""";

		using var response = await this._Http.SendAsync(
			CreateTenantAsStaffSpec._CreateTenantRequest(token, body)
		);

		response.StatusCode.Should()
			.Be(HttpStatusCode.UnprocessableEntity);
	}

	[Fact]
	public async Task
	ItShouldUseDefaultMaxUsersWhenMaxUsersIsMissing() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantName =
			$"Tenant Default Max Missing {Guid.NewGuid():N}";

		var created = await this._CreateTenantSuccessfullyAsync(
			token,
			new {
				name = tenantName,
				initialUsers = new[] {
					new {
						email = $"tenant-default-missing-{Guid.NewGuid():N}@example.com",
						role = "owner",
					},
				},
			}
		);

		await this._AssertTenantMaxUsersAsync(
			created.Id,
			AppEnvironment.Instance.DEFAULT_MAX_USERS_PER_TENANT
		);
	}

	[Fact]
	public async Task
	ItShouldUseDefaultMaxUsersWhenMaxUsersIsNull() {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();
		var tenantName =
			$"Tenant Default Max Null {Guid.NewGuid():N}";

		var created = await this._CreateTenantSuccessfullyAsync(
			token,
			new {
				name = tenantName,
				maxUsers = (int?)null,
				initialUsers = new[] {
					new {
						email = $"tenant-default-null-{Guid.NewGuid():N}@example.com",
						role = "owner",
					},
				},
			}
		);

		await this._AssertTenantMaxUsersAsync(
			created.Id,
			AppEnvironment.Instance.DEFAULT_MAX_USERS_PER_TENANT
		);
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenWhenNonFullAccessStaffUserCreatesTenantOwner() {
		var token = await this._CreateStaffUserTokenWithPermissionAsync(
			AppPermissions.Staff.Tenants.CREATE.Key
		);

		using var response = await this._Http.SendAsync(
			CreateTenantAsStaffSpec._CreateTenantRequest(
				token,
				CreateTenantAsStaffSpec._CreateValidTenantBody("Permissioned Staff Tenant")
			)
		);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Forbidden);

		await response.ShouldBeProblemAsync(ResponseKeys.StaffOwnerRequiresFullAccess.Value);
	}

	[Fact]
	public async Task
	ItShouldReturnUnauthorizedWhenNotAuthenticated() {
		using var response = await this._Http.SendAsync(
			CreateTenantAsStaffSpec._CreateTenantRequest(
				sessionToken: null,
				CreateTenantAsStaffSpec._CreateValidTenantBody("Unauthenticated Tenant")
			)
		);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Unauthorized);
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenForTenantUser() {
		var tenantToken = await this._AuthClient.LoginAsAcmeAdminAsync();

		using var response = await this._Http.SendAsync(
			CreateTenantAsStaffSpec._CreateTenantRequest(
				tenantToken,
				CreateTenantAsStaffSpec._CreateValidTenantBody("Forbidden Tenant User")
			)
		);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Forbidden);
	}

	[Fact]
	public async Task
	ItShouldReturnForbiddenForStaffWithoutPermission() {
		var token =
			await StaffUserTestHelper.CreateUnprivilegedStaffUserTokenAsync(
				this._Fixture,
				this._AuthClient,
				"tenant-create-no-permission",
				"Staff",
				"User"
			);

		using var response = await this._Http.SendAsync(
			CreateTenantAsStaffSpec._CreateTenantRequest(
				token,
				CreateTenantAsStaffSpec._CreateValidTenantBody("Forbidden Staff User")
			)
		);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Forbidden);
	}

	[Theory]
	[MemberData(nameof(CreateTenantAsStaffSpec.InvalidCreateTenantBodies))]
	public async Task
	ItShouldReturnUnprocessableEntityWhenCreateBodyIsInvalid(
		string body,
		string expectedField
	) {
		var token =
			await this._AuthClient.LoginAsStaffAdminAsync();

		using var response = await this._Http.SendAsync(
			CreateTenantAsStaffSpec._CreateTenantRequest(token, body)
		);

		await CreateTenantAsStaffSpec._AssertValidationProblemAsync(response, expectedField);
	}

	public static TheoryData<string, string> InvalidCreateTenantBodies() {
		return new TheoryData<string, string> {
			{
				"""
				{
					"maxUsers": 10,
					"initialUsers": [
						{ "email": "admin@example.com", "role": "owner" }
					]
				}
				""",
				"Name"
			},
			{
				"""
				{
					"name": 123,
					"maxUsers": 10,
					"initialUsers": [
						{ "email": "admin@example.com", "role": "owner" }
					]
				}
				""",
				"Name"
			},
			{
				"""
				{
					"name": "    ",
					"maxUsers": 10,
					"initialUsers": [
						{ "email": "admin@example.com", "role": "owner" }
					]
				}
				""",
				"Name"
			},
			{
				"""
				{
					"name": "Tiny",
					"maxUsers": 10,
					"initialUsers": [
						{ "email": "admin@example.com", "role": "owner" }
					]
				}
				""",
				"Name"
			},
			{
				"""
				{
					"name": "Invalid Max Zero",
					"maxUsers": 0,
					"initialUsers": [
						{ "email": "admin@example.com", "role": "owner" }
					]
				}
				""",
				"MaxUsers"
			},
			{
				"""
				{
					"name": "Invalid Max Negative",
					"maxUsers": -1,
					"initialUsers": [
						{ "email": "admin@example.com", "role": "owner" }
					]
				}
				""",
				"MaxUsers"
			},
			{
				"""
				{
					"name": "Invalid Max String",
					"maxUsers": "10",
					"initialUsers": [
						{ "email": "admin@example.com", "role": "owner" }
					]
				}
				""",
				"MaxUsers"
			},
			{
				"""
				{
					"name": "Invalid Max Decimal",
					"maxUsers": 1.5,
					"initialUsers": [
						{ "email": "admin@example.com", "role": "owner" }
					]
				}
				""",
				"MaxUsers"
			},
			{
				"""
				{
					"name": "Invalid Max Huge",
					"maxUsers": 999999999999999999999999999999,
					"initialUsers": [
						{ "email": "admin@example.com", "role": "owner" }
					]
				}
				""",
				"MaxUsers"
			},
			{
				"""
				{
					"name": "Missing Initial Users",
					"maxUsers": 10
				}
				""",
				"InitialUsers"
			},
			{
				"""
				{
					"name": "Invalid Initial Users",
					"maxUsers": 10,
					"initialUsers": {}
				}
				""",
				"InitialUsers"
			},
			{
				"""
				{
					"name": "Empty Initial Users",
					"maxUsers": 10,
					"initialUsers": []
				}
				""",
				"InitialUsers"
			},
			{
				"""
				{
					"name": "Bad Initial User Item",
					"maxUsers": 10,
					"initialUsers": ["admin@example.com"]
				}
				""",
				"initialUsers[0]"
			},
			{
				"""
				{
					"name": "Missing Initial Email",
					"maxUsers": 10,
					"initialUsers": [
						{ "role": "owner" }
					]
				}
				""",
				"initialUsers[0].email"
			},
			{
				"""
				{
					"name": "Invalid Initial Email Type",
					"maxUsers": 10,
					"initialUsers": [
						{ "email": 123, "role": "owner" }
					]
				}
				""",
				"initialUsers[0].email"
			},
			{
				"""
				{
					"name": "Invalid Initial Email",
					"maxUsers": 10,
					"initialUsers": [
						{ "email": "not-an-email", "role": "owner" }
					]
				}
				""",
				"initialUsers[0].email"
			},
			{
				"""
				{
					"name": "Missing Initial Role",
					"maxUsers": 10,
					"initialUsers": [
						{ "email": "admin@example.com" }
					]
				}
				""",
				"initialUsers[0].role"
			},
			{
				"""
				{
					"name": "Invalid Initial Role Type",
					"maxUsers": 10,
					"initialUsers": [
						{ "email": "admin@example.com", "role": 123 }
					]
				}
				""",
				"initialUsers[0].role"
			},
			{
				"""
				{
					"name": "Invalid Initial Role",
					"maxUsers": 10,
					"initialUsers": [
						{ "email": "admin@example.com", "role": "admin" }
					]
				}
				""",
				"initialUsers[0].role"
			},
			{
				"""
				{
					"name": "Duplicate Initial Emails",
					"maxUsers": 10,
					"initialUsers": [
						{ "email": "duplicate@example.com", "role": "owner" },
						{ "email": "DUPLICATE@example.com", "role": "member" }
					]
				}
				""",
				"InitialUsers"
			},
			{
				"""
				{
					"name": "Missing Initial Owner",
					"maxUsers": 10,
					"initialUsers": [
						{ "email": "user@example.com", "role": "member" }
					]
				}
				""",
				"InitialUsers"
			},
			{
				"""
				{
					"name": "Too Many Initial Users",
					"maxUsers": 1,
					"initialUsers": [
						{ "email": "admin@example.com", "role": "owner" },
						{ "email": "user@example.com", "role": "member" }
					]
				}
				""",
				"InitialUsers"
			},
		};
	}

	private static object _CreateValidTenantBody(string namePrefix) {
		return new {
			name = $"{namePrefix} {Guid.NewGuid():N}",
			maxUsers = 1,
			initialUsers = new[] {
				new {
					email = $"tenant-create-valid-{Guid.NewGuid():N}@example.com",
					role = "owner",
				},
			},
		};
	}

	private static string _GetCreateTenantUrl() {
		return PathUtils.Join(
			Routes.Staff.Root,
			Routes.Tenants.ForStaff.Root,
			Routes.Tenants.ForStaff.Create
		);
	}

	private static HttpRequestMessage _CreateTenantRequest(
		string? sessionToken,
		object body
	) {
		var request = CreateTenantAsStaffSpec._CreateTenantRequest(sessionToken);
		request.Content = JsonContent.Create(body);

		return request;
	}

	private static HttpRequestMessage _CreateTenantRequest(
		string? sessionToken,
		string rawJsonBody
	) {
		var request = CreateTenantAsStaffSpec._CreateTenantRequest(sessionToken);
		request.Content = new StringContent(
			rawJsonBody,
			Encoding.UTF8,
			"application/json"
		);

		return request;
	}

	private static HttpRequestMessage _CreateTenantRequest(
		string? sessionToken
	) {
		var request = new HttpRequestMessage(
			HttpMethod.Post,
			CreateTenantAsStaffSpec._GetCreateTenantUrl()
		);

		if (!string.IsNullOrWhiteSpace(sessionToken)) {
			request = request.WithSessionToken(sessionToken);
		}

		return request;
	}

	private async Task<CreateTenantAsStaffResult> _CreateTenantSuccessfullyAsync(
		string token,
		object body
	) {
		using var response = await this._Http.SendAsync(
			CreateTenantAsStaffSpec._CreateTenantRequest(token, body)
		);

		response.StatusCode.Should()
			.Be(HttpStatusCode.Created);

		var created = await response.Content
			.ReadFromJsonAsync<CreateTenantAsStaffResult>();
		created.Should().NotBeNull();

		Assert.NotNull(created);
		return created;
	}

	[Fact]
	public async Task
	ItShouldNotExposeCreationExceptionDetailsWhenTenantServiceFails() {
		using var bodyDocument = JsonDocument.Parse(
			"""
			{
				"name": "Sanitized Tenant Failure",
				"maxUsers": 1,
				"initialUsers": [
					{
						"email": "sanitized-tenant@example.com",
						"role": "owner"
					}
				]
			}
			"""
		);
		var bodyRoot = bodyDocument.RootElement;
		var body = new CreateTenantAsStaffBody {
			Name = bodyRoot.GetProperty("name"),
			MaxUsers = bodyRoot.GetProperty("maxUsers"),
			InitialUsers = bodyRoot.GetProperty("initialUsers")
		};
		var authContext = new RequestAuthContext {
			AccountStaff = UserAccount.CreateStaffAccount(Guid.NewGuid())
		};
		var tenantService =
			DispatchProxy.Create<ITenantAsStaffService, ThrowingTenantServiceProxy>();

		var result = await CreateTenantAsStaff.Handle(
			body,
			tenantService,
			authContext,
			new NoOpAuditLogService(),
			new AlwaysFullAccessRoleAssignmentGuard(),
			NullLogger<CreateTenantAsStaff>.Instance,
			CancellationToken.None
		);
		var httpContext = new DefaultHttpContext();
		httpContext.Response.Body = new MemoryStream();

		await result.ExecuteAsync(httpContext);

		httpContext.Response.StatusCode.Should()
			.Be(StatusCodes.Status400BadRequest);
		httpContext.Response.ContentType.Should()
			.Be("application/problem+json");
		httpContext.Response.Body.Position = 0;
		using var reader = new StreamReader(httpContext.Response.Body);
		var responseBody = await reader.ReadToEndAsync();
		responseBody.Should().NotContain(
			ThrowingTenantServiceProxy.RawExceptionMessage
		);

		var problem = JsonSerializer.Deserialize<AppProblemDetails>(
			responseBody,
			JsonSerializerOptions.Web
		);
		problem.Should().NotBeNull();
		Assert.NotNull(problem);
		problem.Detail.Should().Be("Failed to create tenant");
		problem.TranslationKey.Should().Be(ResponseKeys.BadRequest);
	}

	private async Task<IReadOnlyList<AuditLog>> _GetAuditRowsAsync(
		string action,
		DateTime startedAt,
		Guid? targetId = null
	) {
		await using var db = this._Fixture.OpenDb();

		var query = db.Context.AuditLog
			.AsNoTracking()
			.Where(log => log.Action == action
				&& log.CreatedAt >= startedAt);

		if (targetId.HasValue) {
			query = query.Where(log => log.TargetId == targetId.Value);
		}

		return await query.ToListAsync();
	}

	private async Task _AssertTenantMaxUsersAsync(
		Guid tenantId,
		int expectedMaxUsers
	) {
		await using var db = this._Fixture.OpenDb();

		var tenant = await db.Context.Tenant
			.Where(t => t.Id == tenantId)
			.SingleAsync();
		tenant.MaxUsers.Should().Be(expectedMaxUsers);
	}
	private async Task<string> _CreateStaffUserTokenWithPermissionAsync(
		string permissionKey
	) {
		var email =
			$"tenant-create-permissioned-{Guid.NewGuid():N}@example.com";
		var userId = await StaffUserTestHelper.SeedStaffUserAsync(
			this._Fixture,
			email
		);

		await using var db = this._Fixture.OpenDb();

		var staffAccount = await db.Context.UserAccount
			.Where(account =>
				account.UserId == userId
				&& account.Scope == AccountScope.Staff
				&& !account.IsDeleted
			)
			.FirstAsync();

		var role = Role.CreateStaffRole(
			$"tenant-create-permission-{Guid.NewGuid():N}",
			"Test-only staff role for tenant creation permission"
		);

		await db.Context.Role.AddAsync(role);
		await db.Context.SaveChangesAsync();

		await db.Context.RolePermission.AddAsync(new RolePermission {
			RoleId = role.GetRequiredId(),
			PermissionKey = permissionKey,
		});
		await db.Context.UserAccountRole.AddAsync(new UserAccountRole {
			UserAccountId = staffAccount.GetRequiredId(),
			RoleId = role.GetRequiredId(),
		});
		await db.Context.SaveChangesAsync();

		return await this._AuthClient.LoginAsync(
			email,
			TestConstants.SeedPassword
		);
	}

	private static async Task _AssertValidationProblemAsync(
		HttpResponseMessage response,
		string fieldName
	) {
		response.StatusCode.Should()
			.Be(HttpStatusCode.UnprocessableEntity);

		var problem =
			await response.Content
				.ReadFromJsonAsync<ValidationProblemDetails>();
		problem.Should().NotBeNull();
		Assert.NotNull(problem);
		problem.TranslationKey.Should()
					.Be(ResponseKeys.RequestBodyValidationFailed.Value);
		problem.Errors.Keys.Should()
			.Contain(fieldName);
	}

	private sealed class NoOpAuditLogService : IAuditLogService {
		public Task LogAsync(
			CreateAuditLogArgs args,
			CancellationToken cancellationToken = default
		) {
			return Task.CompletedTask;
		}

		public Task LogManyAsync(
			IReadOnlyCollection<CreateAuditLogArgs> argsList,
			CancellationToken cancellationToken = default
		) {
			return Task.CompletedTask;
		}
	}

	private sealed class AlwaysFullAccessRoleAssignmentGuard
		: IRoleAssignmentGuard {
		public Task<bool> ActorHasFullAccessAsync(
			RoleAssignmentActor actor,
			CancellationToken cancellationToken = default
		) {
			return Task.FromResult(true);
		}

		public Task<bool> CanAssignRolesAsync(
			RoleAssignmentActor actor,
			IReadOnlyCollection<Guid> roleIds,
			CancellationToken cancellationToken = default
		) {
			return Task.FromResult(true);
		}

		public Task<bool> HoldsRolePermissionsAsync(
			StaffRoleGrantArgs args,
			CancellationToken cancellationToken = default
		) {
			return Task.FromResult(true);
		}

		public Task<HashSet<Guid>> FindGivableRoleIdsAsync(
			RoleAssignmentActor actor,
			IReadOnlyCollection<Guid> roleIds,
			CancellationToken cancellationToken = default
		) {
			return Task.FromResult(roleIds.ToHashSet());
		}

		public Task<HashSet<Guid>> FindGivableStaffRoleIdsAsync(
			Guid actorUserId,
			IReadOnlyCollection<Guid> roleIds,
			CancellationToken cancellationToken = default
		) {
			return Task.FromResult(roleIds.ToHashSet());
		}
	}

	public class ThrowingTenantServiceProxy : DispatchProxy {
		public const string RawExceptionMessage =
			"Host=prod-db;Username=admin;Password=super-secret";

		protected override object? Invoke(
			MethodInfo? targetMethod,
			object?[]? args
		) {
			if (
				targetMethod?.Name
				== nameof(ITenantAsStaffService.CreateTenantWithInitialUsersAsync)
			) {
				throw new InvalidOperationException(CreateTenantAsStaffSpec.ThrowingTenantServiceProxy.RawExceptionMessage);
			}

			throw new NotSupportedException(
				$"Unexpected service call: {targetMethod?.Name}"
			);
		}
	}
}
