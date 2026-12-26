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

namespace PublyApp.Api.Modules.Settings.Handlers.Tenant;

public class UpdateTenantSettingsGeneralBody {
	public JsonElement Name { get; init; }
	public JsonElement LogoUrl { get; init; }
	public JsonElement LegalName { get; init; }
	public JsonElement Description { get; init; }
	public JsonElement WebsiteUrl { get; init; }
	public JsonElement BillingEmail { get; init; }
	public JsonElement SupportEmail { get; init; }
	public JsonElement DefaultLocale { get; init; }
	public JsonElement Timezone { get; init; }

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
		return this.LogoUrl.ToPatchString("Field", trim: true);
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
}

public class UpdateTenantSettingsGeneralBodyValidator
	: AbstractValidator<UpdateTenantSettingsGeneralBody> {
	public UpdateTenantSettingsGeneralBodyValidator() {
		this.RuleFor(x => x.Name)
			.MustBePatchFieldStringWithLength("Name", 5, TenantValidationRules.NameMaxLength);

		this.RuleFor(x => x.LogoUrl)
			.MustBePatchFieldLogoUrl();

		this.RuleFor(x => x.LegalName)
			.MustBePatchFieldStringWithMaxLength("LegalName", 256);

		this.RuleFor(x => x.Description)
			.MustBePatchFieldStringWithMaxLength("Description", 1024);

		this.RuleFor(x => x.WebsiteUrl)
			.MustBePatchFieldClearableUrl("WebsiteUrl", TenantValidationRules.WebsiteUrlMaxLength);

		this.RuleFor(x => x.BillingEmail)
			.MustBePatchFieldEmailWithMaxLength("BillingEmail", StringExtensions.MaxEmailAddressLength);

		this.RuleFor(x => x.SupportEmail)
			.MustBePatchFieldEmailWithMaxLength("SupportEmail", StringExtensions.MaxEmailAddressLength);

		this.RuleFor(x => x.DefaultLocale)
			.MustBePatchFieldLocale();

		this.RuleFor(x => x.Timezone)
			.MustBePatchFieldTimezone();
	}
}

public sealed class UpdateTenantSettingsForTenant {
	public static async Task<Results<
		Ok<TenantSettingsGeneralResult>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult,
		AppInternalServerErrorHttpResult
	>> Handle(
		[FromBody] UpdateTenantSettingsGeneralBody body,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ITenantAsStaffService tenantService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] ILogger<UpdateTenantSettingsForTenant> logger,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(authContext.TenantId, out var tenantId)) {
			throw new InvalidOperationException(
				$"{nameof(authContext.TenantId)} is not a GUID"
			);
		}

		var name = body.GetName();
		var logoUrl = body.GetLogoUrl();
		var legalName = body.GetLegalName();
		var description = body.GetDescription();
		var websiteUrl = body.GetWebsiteUrl();
		var billingEmail = body.GetBillingEmail();
		var supportEmail = body.GetSupportEmail();
		var defaultLocale = body.GetDefaultLocale();
		var timezone = body.GetTimezone();

		var args = new UpdateTenantAsStaffArgs(
			Name: name,
			LogoUrl: logoUrl,
			MaxUsers: null,
			LegalName: legalName,
			Description: description,
			WebsiteUrl: websiteUrl,
			BillingEmail: billingEmail,
			SupportEmail: supportEmail,
			DefaultLocale: defaultLocale,
			Timezone: timezone,
			Notes: PatchField<string?>.Absent()
		);

		// Guard against empty PATCH body
		if (!args.HasAnyField) {
			return TypedProblems.BadRequest(
				"No fields to update",
				ResponseKeys.BadRequest
			);
		}

		var result = await tenantService.UpdateTenantAsync(
			tenantId,
			args,
			cancellationToken
		);

		if (result is UpdateTenantResult.NotFound) {
			if (logger.IsEnabled(LogLevel.Debug)) {
				logger.LogDebug(
					"Tenant not found for settings update: {@LogData}",
					new { TenantId = tenantId }
				);
			}

			return TypedProblems.NotFound(
				"Tenant not found",
				ResponseKeys.TenantNotFound
			);
		}

		if (result is not UpdateTenantResult.Success success) {
			throw new InvalidOperationException(
				$"Unknown update tenant result: {result.GetType().Name}"
			);
		}

		var account = authContext.GetRequiredTenantAccount();

		// The update already committed above; audit persistence is best-effort
		// from here so it never turns an already-successful mutation into a 500.
		try {
			await auditLogService.LogAsync(
				new CreateAuditLogArgs(
					UserId: account.UserId,
					Action: TenantAuditActions.Tenant.Updated,
					TargetId: tenantId,
					Details: new {
						Name = name,
						LogoUrl = logoUrl.ValueOrDefault,
						LegalName = legalName.ValueOrDefault,
						Description = description.ValueOrDefault,
						WebsiteUrl = websiteUrl.ValueOrDefault,
						BillingEmail = billingEmail.ValueOrDefault,
						SupportEmail = supportEmail.ValueOrDefault,
						DefaultLocale = defaultLocale.ValueOrDefault,
						Timezone = timezone.ValueOrDefault
					}
				),
				CancellationToken.None
			);
		} catch (Exception ex) {
			logger.LogWarning(
				ex,
				"Failed to write audit log for tenant settings update {TenantId} "
				+ "by tenant user {UserId}",
				tenantId,
				account.UserId
			);
		}

		return TypedResults.Ok(GetTenantSettingsForTenant.ToResult(success.Tenant));
	}
}
