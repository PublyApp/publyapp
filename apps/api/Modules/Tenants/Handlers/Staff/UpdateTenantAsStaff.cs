using System.Text.Json;

using FluentValidation;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Extensions;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Tenants.Audit;
using PublyApp.Api.Modules.Tenants.Services;
using PublyApp.Api.Modules.Tenants.Validation;

namespace PublyApp.Api.Modules.Tenants.Handlers.Staff;

public record UpdateTenantAsStaffBody {
	public JsonElement Name { get; init; }
	public JsonElement LogoUrl { get; init; }
	public JsonElement? MaxUsers { get; init; }
	public JsonElement LegalName { get; init; }
	public JsonElement Description { get; init; }
	public JsonElement WebsiteUrl { get; init; }
	public JsonElement BillingEmail { get; init; }
	public JsonElement SupportEmail { get; init; }
	public JsonElement DefaultLocale { get; init; }
	public JsonElement Timezone { get; init; }
	public JsonElement Notes { get; init; }

	public string? GetName() {
		return this.Name.ValueKind switch {
			JsonValueKind.Undefined =>
				null,
			JsonValueKind.String =>
				this.Name.GetValueAsString(),
			JsonValueKind.Null
				or JsonValueKind.Object
				or JsonValueKind.Array
				or JsonValueKind.Number
				or JsonValueKind.True
				or JsonValueKind.False => throw new InvalidOperationException(
				"Name must be a string or omitted"
			),
			_ => throw new ArgumentOutOfRangeException(
				nameof(this.Name),
				this.Name.ValueKind,
				$"Unhandled JsonValueKind: {this.Name.ValueKind}"
			),
		};
	}

	public PatchField<string?> GetLogoUrl() {
		return this.LogoUrl.ToPatchString(nameof(this.LogoUrl), trim: true);
	}

	public int? GetMaxUsers() {
		return this.MaxUsers?.GetValueAsInt32OrNull();
	}

	public PatchField<string?> GetLegalName() {
		return this.LegalName.ToPatchString("Field", trim: true);
	}

	public PatchField<string?> GetDescription() {
		return this.Description.ToPatchString("Field", trim: true);
	}

	public PatchField<string?> GetWebsiteUrl() {
		return this.WebsiteUrl.ToPatchString("Field", trim: true);
	}

	public PatchField<string?> GetBillingEmail() {
		return this.BillingEmail.ToPatchString("Field", trim: true);
	}

	public PatchField<string?> GetSupportEmail() {
		return this.SupportEmail.ToPatchString("Field", trim: true);
	}

	public PatchField<string?> GetDefaultLocale() {
		return this.DefaultLocale.ToPatchString("Field", trim: true);
	}

	public PatchField<string?> GetTimezone() {
		return this.Timezone.ToPatchString("Field", trim: true);
	}

	public PatchField<string?> GetNotes() {
		return this.Notes.ToPatchString("Field", trim: true);
	}
}

public class UpdateTenantAsStaffBodyValidator
	: AbstractValidator<UpdateTenantAsStaffBody> {
	public UpdateTenantAsStaffBodyValidator() {
		this.RuleFor(x => x.Name)
			.MustBePatchFieldStringWithLength("Name", 5, TenantValidationRules.NameMaxLength);

		this.RuleFor(x => x.LogoUrl)
			.MustBePatchFieldLogoUrl();

		this.RuleFor(x => x.MaxUsers).Custom((element, context) => {
			if (element is null) {
				return; // field absent / wrapper-null → omitted, OK
			}
			if (element.Value.ValueKind != JsonValueKind.Number) {
				context.AddFailure("MaxUsers must be a number");
				return;
			}
			if (!element.Value.TryGetInt32(out var value) || value <= 0) {
				context.AddFailure("MaxUsers must be greater than 0");
			}
		});

		this.RuleFor(x => x.LegalName)
			.MustBePatchFieldStringWithMaxLength("LegalName", 256);

		this.RuleFor(x => x.Description)
			.MustBePatchFieldStringWithMaxLength("Description", 1024);

		this.RuleFor(x => x.WebsiteUrl)
			.MustBePatchFieldClearableUrl("WebsiteUrl", TenantValidationRules.WebsiteUrlMaxLength);

		this.RuleFor(x => x.BillingEmail)
			.MustBePatchFieldEmailWithMaxLength("BillingEmail", 320);

		this.RuleFor(x => x.SupportEmail)
			.MustBePatchFieldEmailWithMaxLength("SupportEmail", 320);

		this.RuleFor(x => x.DefaultLocale)
			.MustBePatchFieldLocale();

		this.RuleFor(x => x.Timezone)
			.MustBePatchFieldTimezone();

		this.RuleFor(x => x.Notes)
			.MustBePatchFieldStringWithMaxLength("Notes", 4000);
	}
}

public sealed class UpdateTenantAsStaff {
	public static async Task<Results<
		Ok<GetTenantAsStaffResult>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult
	>> Handle(
		[FromRoute] string tenantId,
		[FromBody] UpdateTenantAsStaffBody body,
		[FromServices] ITenantAsStaffService tenantService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ILogger<UpdateTenantAsStaff> logger,
		CancellationToken cancellationToken = default
	) {
		if (!Guid.TryParse(tenantId, out var tenantIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid tenant ID",
				ResponseKeys.MalformedId
			);
		}

		var name = body.GetName();
		var logoUrl = body.GetLogoUrl();
		var maxUsers = body.GetMaxUsers();
		var legalName = body.GetLegalName();
		var description = body.GetDescription();
		var websiteUrl = body.GetWebsiteUrl();
		var billingEmail = body.GetBillingEmail();
		var supportEmail = body.GetSupportEmail();
		var defaultLocale = body.GetDefaultLocale();
		var timezone = body.GetTimezone();
		var notes = body.GetNotes();

		// Guard against empty PATCH body
		if (name is null
			&& !logoUrl.IsPresent
			&& maxUsers is null
			&& !legalName.IsPresent
			&& !description.IsPresent
			&& !websiteUrl.IsPresent
			&& !billingEmail.IsPresent
			&& !supportEmail.IsPresent
			&& !defaultLocale.IsPresent
			&& !timezone.IsPresent
			&& !notes.IsPresent) {
			return TypedProblems.BadRequest(
				"No fields to update",
				ResponseKeys.BadRequest
			);
		}

		var args = new UpdateTenantAsStaffArgs(
			Name: name,
			LogoUrl: logoUrl,
			MaxUsers: maxUsers,
			LegalName: legalName,
			Description: description,
			WebsiteUrl: websiteUrl,
			BillingEmail: billingEmail,
			SupportEmail: supportEmail,
			DefaultLocale: defaultLocale,
			Timezone: timezone,
			Notes: notes
		);

		var result = await tenantService.UpdateTenantAsync(
			tenantIdGuid, args, cancellationToken
		);

		if (result is UpdateTenantResult.NotFound) {
			return TypedProblems.NotFound(
				"Tenant not found",
				ResponseKeys.TenantNotFound
			);
		}
		if (result is UpdateTenantResult.MaxUsersBelowCurrentCount) {
			return TypedProblems.BadRequest(
				"Max users cannot be less than "
				+ "the current number of users",
				ResponseKeys
					.TenantMaxUsersBelowCount
			);
		}

		var account = authContext.GetRequiredStaffAccount();

		if (result is not UpdateTenantResult.Success success) {
			throw new InvalidOperationException(
				$"Unknown update tenant result: {result.GetType().Name}"
			);
		}
		var tenant = success.Tenant;
		var usersCount = success.UsersCount;

		// The tenant mutation already committed durably above. Audit persistence
		// is best-effort from here on: it must never turn an already-successful
		// update into a 500 that tells the caller to retry (round-5 API F2).
		try {
			await auditLogService.LogAsync(
				new CreateAuditLogArgs(
					UserId: account.UserId,
					Action: TenantAuditActions.Tenant.Updated,
					TargetId: tenantIdGuid,
					Details: new {
						Name = args.Name,
						LogoUrl = args.LogoUrl.IsPresent
							? args.LogoUrl.Value : null,
						MaxUsers = args.MaxUsers,
						LegalName = args.LegalName.IsPresent
							? args.LegalName.Value : null,
						Description = args.Description.IsPresent
							? args.Description.Value : null,
						WebsiteUrl = args.WebsiteUrl.IsPresent
							? args.WebsiteUrl.Value : null,
						BillingEmail = args.BillingEmail.IsPresent
							? args.BillingEmail.Value : null,
						SupportEmail = args.SupportEmail.IsPresent
							? args.SupportEmail.Value : null,
						DefaultLocale = args.DefaultLocale.IsPresent
							? args.DefaultLocale.Value : null,
						Timezone = args.Timezone.IsPresent
							? args.Timezone.Value : null,
						Notes = args.Notes.IsPresent
							? args.Notes.Value : null,
					}
				),
				cancellationToken
			);
		} catch (Exception ex) {
			logger.LogWarning(
				ex,
				"Failed to write audit log for tenant update {TenantId} by staff user {UserId}",
				tenantIdGuid,
				account.UserId
			);
		}

		return TypedResults.Ok(new GetTenantAsStaffResult {
			TenantId = tenant.GetRequiredId(),
			Name = tenant.Name,
			Code = tenant.Code,
			LogoUrl = tenant.LogoUrl,
			MaxUsers = tenant.MaxUsers,
			Status = tenant.Status,
			UsersCount = usersCount,
			LegalName = tenant.LegalName,
			Description = tenant.Description,
			WebsiteUrl = tenant.WebsiteUrl,
			BillingEmail = tenant.BillingEmail,
			SupportEmail = tenant.SupportEmail,
			DefaultLocale = tenant.DefaultLocale,
			Timezone = tenant.Timezone,
			Notes = tenant.Notes,
			LastActivityAt = tenant.LastActivityAt,
			CreatedAt = tenant.CreatedAt,
			UpdatedAt = tenant.UpdatedAt,
		});
	}
}
