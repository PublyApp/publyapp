using System.Text.Json;
using System.Text.RegularExpressions;

using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Tenants.Audit;
using PublyApp.Api.Modules.Tenants.Services;
using PublyApp.Api.Modules.Tenants.Validation;

namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

public record CreateTenantAsStaffInitialUserItem(string Email, string Role);

public class CreateTenantAsStaffBody {
	public JsonElement Name { get; set; }
	public JsonElement MaxUsers { get; set; }
	public JsonElement InitialUsers { get; set; }
	public JsonElement? Code { get; set; }
	public JsonElement? SeedDefaultRole { get; set; }
	public JsonElement? LogoUrl { get; set; }
	public JsonElement? LegalName { get; set; }
	public JsonElement? Description { get; set; }
	public JsonElement? WebsiteUrl { get; set; }
	public JsonElement? BillingEmail { get; set; }
	public JsonElement? SupportEmail { get; set; }
	public JsonElement? DefaultLocale { get; set; }
	public JsonElement? Timezone { get; set; }
	public JsonElement? Notes { get; set; }

	public string GetName() {
		return this.Name.GetValueAsString();
	}

	public int? GetMaxUsers() {
		return this.MaxUsers.GetValueAsInt32OrNull();
	}

	public string? GetCode() {
		return this.Code.GetValueAsStringOrNull();
	}

	public string? GetLogoUrl() {
		return this.LogoUrl.GetValueAsStringOrNull().ToTrimmedOrNull();
	}

	public string? GetLegalName() {
		return this.LegalName.GetValueAsStringOrNull().ToTrimmedOrNull();
	}

	public string? GetDescription() {
		return this.Description.GetValueAsStringOrNull().ToTrimmedOrNull();
	}

	public string? GetWebsiteUrl() {
		return this.WebsiteUrl.GetValueAsStringOrNull().ToTrimmedOrNull();
	}

	public string? GetBillingEmail() {
		return this.BillingEmail.GetValueAsStringOrNull().ToTrimmedOrNull();
	}

	public string? GetSupportEmail() {
		return this.SupportEmail.GetValueAsStringOrNull().ToTrimmedOrNull();
	}

	public string? GetDefaultLocale() {
		return this.DefaultLocale.GetValueAsStringOrNull().ToTrimmedOrNull();
	}

	public string? GetTimezone() {
		return this.Timezone.GetValueAsStringOrNull().ToTrimmedOrNull();
	}

	public string? GetNotes() {
		return this.Notes.GetValueAsStringOrNull().ToTrimmedOrNull();
	}

	public bool GetSeedDefaultRole() {
		var kind = this.SeedDefaultRole?.ValueKind;
		if (kind is null or JsonValueKind.Null or JsonValueKind.Undefined) {
			return true;
		}
		return this.SeedDefaultRole.GetValueAsBoolean();
	}

	public List<CreateTenantAsStaffInitialUserItem> GetInitialUsers() {
		if (this.InitialUsers.ValueKind != JsonValueKind.Array) {
			throw new ArgumentException("InitialUsers must be an array", nameof(this.InitialUsers));
		}

		var users = new List<CreateTenantAsStaffInitialUserItem>();
		foreach (var item in this.InitialUsers.EnumerateArray()) {
			var email = item.GetProperty("email").GetValueAsString().ToCleanEmailAddress();
			var role = item.GetProperty("role").GetValueAsString();

			users.Add(new CreateTenantAsStaffInitialUserItem(email, role));
		}

		return users;
	}
}

/// <summary>
/// Keeps staff tenant creation input checks centralized at the request boundary while preserving
/// JsonElement request semantics. Follows the JsonElementRules.* convention in
/// docs/guides/validator-conventions.md.
/// </summary>
public partial class CreateTenantAsStaffBodyValidator : AbstractValidator<CreateTenantAsStaffBody> {
	// Lowercase letters, digits, and single hyphens between segments — mirrors the canonical
	// shape of the random codes (Tenant.Code setter also lowercases, but we reject uppercase
	// input outright rather than silently transforming it into a different string than sent).
	private const int _CodeMinLength = 3;
	private const int _CodeMaxLength = 40;

	[GeneratedRegex("^[a-z0-9]+(?:-[a-z0-9]+)*$")]
	private static partial Regex _CodeFormatRegex();

	public CreateTenantAsStaffBodyValidator() {
		this.RuleFor(x => x.Name)
			.MustBeRequiredStringWithLength("Name", 5, TenantValidationRules.NameMaxLength);

		this.RuleFor(x => x.MaxUsers).Custom((element, context) => {
			var kind = element.ValueKind;
			if (kind is JsonValueKind.Null or JsonValueKind.Undefined) {
				return;
			}
			if (kind is JsonValueKind.Number) {
				if (!element.TryGetInt32(out var v) || v <= 0) {
					context.AddFailure("MaxUsers must be greater than 0 when provided");
				}
				return;
			}
			context.AddFailure("MaxUsers must be a number, null, or undefined");
		});

		this.RuleFor(x => x.Code).Custom(CreateTenantAsStaffBodyValidator._ValidateCode);

		this.RuleFor(x => x.SeedDefaultRole)
			.MustBeNullableBoolean("SeedDefaultRole");

		this.RuleFor(x => x.LogoUrl)
			.MustBeNullableLogoUrl();

		this.RuleFor(x => x.LegalName)
			.MustBeNullableStringWithMaxLength("LegalName", 256);

		this.RuleFor(x => x.Description)
			.MustBeNullableStringWithMaxLength("Description", 1024);

		this.RuleFor(x => x.WebsiteUrl)
			.MustBeNullableClearableUrl("WebsiteUrl", TenantValidationRules.WebsiteUrlMaxLength);

		this.RuleFor(x => x.BillingEmail)
			.MustBeNullableEmailWithMaxLength("BillingEmail", StringExtensions.MaxEmailAddressLength);

		this.RuleFor(x => x.SupportEmail)
			.MustBeNullableEmailWithMaxLength("SupportEmail", StringExtensions.MaxEmailAddressLength);

		this.RuleFor(x => x.DefaultLocale)
			.MustBeNullableLocale();

		this.RuleFor(x => x.Timezone)
			.MustBeNullableTimezone();

		this.RuleFor(x => x.Notes)
			.MustBeNullableStringWithMaxLength("Notes", 4000);

		this.RuleFor(x => x.InitialUsers)
			.Custom(CreateTenantAsStaffBodyValidator._ValidateInitialUsers);
	}

	private static void _ValidateCode(
		JsonElement? element,
		ValidationContext<CreateTenantAsStaffBody> context
	) {
		if (element is null) {
			return;
		}

		var kind = element.Value.ValueKind;
		if (kind is JsonValueKind.Null or JsonValueKind.Undefined) {
			return;
		}

		if (kind != JsonValueKind.String) {
			context.AddFailure("Identifier must be a string, null, or omitted");
			return;
		}

		var code = element.Value.GetString();
		if (string.IsNullOrWhiteSpace(code)) {
			context.AddFailure("Identifier must not be empty when provided");
			return;
		}

		if (code.Length is < CreateTenantAsStaffBodyValidator._CodeMinLength or > CreateTenantAsStaffBodyValidator._CodeMaxLength) {
			context.AddFailure(
				$"Identifier must be between {CreateTenantAsStaffBodyValidator._CodeMinLength} and {CreateTenantAsStaffBodyValidator._CodeMaxLength} characters"
			);
			return;
		}

		if (!CreateTenantAsStaffBodyValidator._CodeFormatRegex().IsMatch(code)) {
			context.AddFailure(
				"Identifier must contain only lowercase letters, digits, and hyphens, "
				+ "and cannot start or end with a hyphen"
			);
		}
	}

	private static void _ValidateInitialUsers(
		JsonElement element,
		ValidationContext<CreateTenantAsStaffBody> context
	) {
		if (element.ValueKind
			is JsonValueKind.Undefined
			or JsonValueKind.Null) {
			context.AddFailure("InitialUsers is required");
			return;
		}

		if (element.ValueKind != JsonValueKind.Array) {
			context.AddFailure("InitialUsers must be an array");
			return;
		}

		var array = element.EnumerateArray().ToList();

		if (array.Count == 0) {
			context.AddFailure("At least one initial user is required");
			return;
		}

		var body = context.InstanceToValidate;
		// Invalid numeric tokens are reported by the MaxUsers rule above; avoid
		// throwing here while validating the independent InitialUsers rule.
		var maxUsers = AppEnvironment.Instance.DEFAULT_MAX_USERS_PER_TENANT;
		if (
			body?.MaxUsers.ValueKind == JsonValueKind.Number &&
			body.MaxUsers.TryGetInt32(out var parsedMaxUsers)
		) {
			maxUsers = parsedMaxUsers;
		}

		if (array.Count > maxUsers) {
			context.AddFailure(
				$"InitialUsers count ({array.Count}) cannot exceed MaxUsers ({maxUsers})"
			);
			return;
		}

		var emailOccurrences = BulkEmailValidation.NewOccurrences();
		var hasOwner = false;

		for (var i = 0; i < array.Count; i++) {
			var item = array[i];

			if (item.ValueKind != JsonValueKind.Object) {
				context.AddFailure($"initialUsers[{i}]", "Must be an object");
				continue;
			}

			BulkEmailValidation.ValidateItemEmail(
				context, item, $"initialUsers[{i}].email",
				"Email is required", "Must be a string", emailOccurrences
			);

			if (!item.TryGetProperty("role", out var roleElement)) {
				context.AddFailure($"initialUsers[{i}].role", "Role is required");
			} else if (roleElement.ValueKind != JsonValueKind.String) {
				context.AddFailure($"initialUsers[{i}].role", "Must be a string");
			} else {
				var role = roleElement.GetString();
				if (string.IsNullOrWhiteSpace(role)) {
					context.AddFailure($"initialUsers[{i}].role", "Role is required");
				} else if (string.Equals(role, "owner", StringComparison.OrdinalIgnoreCase)) {
					hasOwner = true;
				} else if (!string.Equals(role, "member", StringComparison.OrdinalIgnoreCase)) {
					context.AddFailure(
						$"initialUsers[{i}].role",
						"Role must be 'owner' or 'member'"
					);
				}
			}
		}

		BulkEmailValidation.ValidateNoDuplicateEmails(
			context, "InitialUsers", "Duplicate emails: ", emailOccurrences
		);

		if (!hasOwner) {
			context.AddFailure(
				"InitialUsers",
				"At least one user with role 'owner' is required"
			);
		}
	}
}

public class CreateTenantAsStaffResult {
	public Guid Id { get; set; }
	public string Name { get; set; } = string.Empty;
}

public sealed class CreateTenantAsStaff {
	public static async Task<
	Results<
	Created<CreateTenantAsStaffResult>,
	AppBadRequestHttpResult,
	AppValidationProblemHttpResult,
	AppInternalServerErrorHttpResult,
	AppForbiddenHttpResult
	>>
	Handle(
		[FromBody] CreateTenantAsStaffBody body,
		[FromServices] ITenantAsStaffService tenantAsStaffService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRoleAssignmentGuard roleAssignmentGuard,
		[FromServices] ILogger<CreateTenantAsStaff> logger,
		CancellationToken cancellationToken
	) {
		var staffAccount = authContext.GetRequiredStaffAccount();

		var tenantName = body.GetName();
		var maxUsers = body.GetMaxUsers();
		var initialUsersItems = body.GetInitialUsers();
		var code = body.GetCode();
		var seedDefaultRole = body.GetSeedDefaultRole();
		var logoUrl = body.GetLogoUrl();
		var legalName = body.GetLegalName();
		var description = body.GetDescription();
		var websiteUrl = body.GetWebsiteUrl();
		var billingEmail = body.GetBillingEmail();
		var supportEmail = body.GetSupportEmail();
		var defaultLocale = body.GetDefaultLocale();
		var timezone = body.GetTimezone();
		var notes = body.GetNotes();

		var effectiveMaxUsers = maxUsers ?? AppEnvironment.Instance.DEFAULT_MAX_USERS_PER_TENANT;

		if (initialUsersItems.Any(u => string.Equals(u.Role, "owner", StringComparison.OrdinalIgnoreCase))
			&& !await roleAssignmentGuard.ActorHasFullAccessAsync(
				RoleAssignmentActor.Staff(staffAccount.UserId),
				cancellationToken
			)) {
			return TypedProblems.Forbidden(
				"Only a full-access staff member can create a tenant owner",
				ResponseKeys.StaffOwnerRequiresFullAccess
			);
		}

		var initialUsers = initialUsersItems
			.Select(u => (
				u.Email,
				IsOwner: string.Equals(u.Role, "owner", StringComparison.OrdinalIgnoreCase)
			))
			.ToList();

		try {
			var args = new CreateTenantWithInitialUsersArgs(
				Name: tenantName,
				MaxUsers: effectiveMaxUsers,
				InitialUsers: initialUsers,
				InvitedByUserId: staffAccount.UserId,
				Code: code,
				SeedDefaultRole: seedDefaultRole,
				LogoUrl: logoUrl,
				LegalName: legalName,
				Description: description,
				WebsiteUrl: websiteUrl,
				BillingEmail: billingEmail,
				SupportEmail: supportEmail,
				DefaultLocale: defaultLocale,
				Timezone: timezone,
				Notes: notes
			);

			var outcome = await tenantAsStaffService.CreateTenantWithInitialUsersAsync(
				args,
				cancellationToken
			);

			if (outcome is CreateTenantWithInitialUsersOutcome.CodeAlreadyTaken) {
				return TypedProblems.ValidationProblem(
					"This identifier is already taken",
					ResponseKeys.CodeAlreadyTaken,
					new Dictionary<string, string[]> {
						{ "code", ["This identifier is already taken"] }
					}
				);
			}

			if (outcome is CreateTenantWithInitialUsersOutcome.InitialUsersHaveStaffAccount refused) {
				return TypedProblems.ValidationProblem(
					"One or more initial users already have a staff account",
					ResponseKeys.UserHasStaffAccount,
					refused.Emails.ToDictionary(
						email => email,
						email => new[] { $"{email}: This user already has a staff account" }
					)
				);
			}

			if (outcome is CreateTenantWithInitialUsersOutcome.CodeGenerationFailed) {
				return TypedProblems.InternalServerError(
					"Failed to generate a unique tenant identifier. Please try again.",
					ResponseKeys.InternalServerError
				);
			}

			if (outcome is not CreateTenantWithInitialUsersOutcome.Success success) {
				throw new InvalidOperationException(
					$"Unknown create tenant with initial users outcome: {outcome.GetType().Name}"
				);
			}

			var result = success.Data;

			// CreateTenantWithInitialUsersAsync persisted a durable email outbox row
			// per invitation in the same transaction as the tenant/invitation rows
			// (round-5 API F3); InvitationEmailOutboxDispatcher delivers them
			// out-of-band, so there is nothing to schedule here.

			if (logger.IsEnabled(LogLevel.Information)) {
				logger.LogInformation(
					"Created tenant {TenantId} with {UserCount} initial user invitations",
					result.Tenant.GetRequiredId(),
					result.InvitationTokens.Count
				);
			}

			// The creation already committed above; audit persistence is best-effort
			// from here so it never turns an already-successful mutation into a 500.
			try {
				await auditLogService.LogAsync(
					new CreateAuditLogArgs(
						UserId: staffAccount.UserId,
						Action: TenantAuditActions.Tenant.Created,
						TargetId: result.Tenant.GetRequiredId(),
						Details: new { TenantName = result.Tenant.Name }
					),
					CancellationToken.None
				);
			} catch (Exception ex) {
				logger.LogWarning(
					ex,
					"Failed to write audit log for tenant creation {TenantId} by staff user {UserId}",
					result.Tenant.GetRequiredId(),
					staffAccount.UserId
				);
			}

			return TypedResults.Created(
				(string?)null,
				new CreateTenantAsStaffResult {
					Id = result.Tenant.GetRequiredId(),
					Name = result.Tenant.Name
				}
			);

		} catch (InvalidOperationException ex) {
			if (logger.IsEnabled(LogLevel.Warning)) {
				var (exceptionDescription, exceptionStack) =
					JobErrorSanitizer.DescribeForLog(ex);
				logger.LogWarning(
					"Tenant creation validation failed: {ExceptionDescription} "
					+ "{ExceptionStack}",
					exceptionDescription,
					exceptionStack
				);
			}

			return TypedProblems.BadRequest(
				"Failed to create tenant",
				ResponseKeys.BadRequest
			);
		}
	}
}
