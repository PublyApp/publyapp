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
using PublyApp.Api.Modules.Roles.Audit;
using PublyApp.Api.Modules.Roles.Services;
using PublyApp.Api.Modules.Roles.Validation;

namespace PublyApp.Api.Modules.Roles.Handlers.Staff;

public record UpdateTenantRoleAsStaffBody {
	public JsonElement Name { get; init; }
	public JsonElement Description { get; init; }
	public JsonElement Icon { get; init; }
	public JsonElement Tone { get; init; }

	public PatchField<string?> GetName() {
		return this.Name.ValueKind switch {
			JsonValueKind.Undefined =>
				PatchField<string?>.Absent(),
			JsonValueKind.String =>
				PatchField<string?>.Set(this.Name.GetValueAsString()),
			JsonValueKind.Null =>
				throw new InvalidOperationException(
					"Name cannot be null. Omit the field to keep the current value."
				),
			JsonValueKind.Object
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

	public PatchField<string?> GetDescription() {
		return this.Description.ToPatchString(nameof(this.Description));
	}

	public PatchField<string?> GetIcon() {
		return this.Icon.ToPatchString(nameof(this.Icon));
	}

	public PatchField<string?> GetTone() {
		return this.Tone.ToPatchString(nameof(this.Tone));
	}

}

public class UpdateTenantRoleAsStaffBodyValidator
	: AbstractValidator<UpdateTenantRoleAsStaffBody> {
	public UpdateTenantRoleAsStaffBodyValidator() {
		this.RuleFor(x => x.Name)
			.MustBePatchFieldStringWithLength("Name", 2, 100, trim: true);

		this.RuleFor(x => x.Description)
			.MustBePatchFieldStringWithMaxLength("Description", 500, trim: true);

		this.RuleFor(x => x.Icon)
			.MustBePatchFieldStringInSet(
				"Icon",
				RoleStyleValidationRules.Icons
			);

		this.RuleFor(x => x.Tone)
			.MustBePatchFieldStringInSet(
				"Tone",
				RoleStyleValidationRules.Tones
			);
	}
}

public sealed class UpdateTenantRoleAsStaff {
	public static async Task<Results<
		Ok<GetTenantRoleByIdResponse>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult,
			AppForbiddenHttpResult
	>> Handle(
		[FromRoute] string tenantId,
		[FromRoute] string roleId,
		[FromBody] UpdateTenantRoleAsStaffBody body,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ITenantRoleAsStaffService tenantRoleService,
		[FromServices] IAuditLogService auditLogService,
		CancellationToken cancellationToken
	) {
		if (!Guid.TryParse(tenantId, out var tenantIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid tenant ID",
				ResponseKeys.MalformedId
			);
		}

		if (!Guid.TryParse(roleId, out var roleIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid roleId",
				ResponseKeys.MalformedId
			);
		}

		var name = body.GetName();
		var description = body.GetDescription();
		var icon = body.GetIcon();
		var tone = body.GetTone();

		if (!name.IsPresent
			&& !description.IsPresent
			&& !icon.IsPresent
			&& !tone.IsPresent) {
			return TypedProblems.BadRequest(
				"No fields to update",
				ResponseKeys.BadRequest
			);
		}

		var args = new UpdateTenantRoleArgs(
			TenantId: tenantIdGuid,
			RoleId: roleIdGuid,
			Name: name,
			Description: description,
			Icon: icon,
			Tone: tone
		);
		var result = await tenantRoleService.UpdateTenantRoleAsync(args, cancellationToken);

		return result switch {
			UpdateTenantRoleResult.Success success => await UpdateTenantRoleAsStaff._CompleteAsync(
				success, args, authContext, auditLogService, cancellationToken
			),
			UpdateTenantRoleResult.RoleNotFound => TypedProblems.NotFound(
				"Role not found",
				ResponseKeys.NotFound
			),
			UpdateTenantRoleResult.SystemRoleProtected => TypedProblems.Forbidden(
				"The full-access system role cannot be edited",
				ResponseKeys.FullAccessRoleProtected
			),
			UpdateTenantRoleResult.RoleNameExists nameExists => TypedProblems.BadRequest(
				$"Role name already exists: {nameExists.Name}",
				ResponseKeys.RoleNameAlreadyExists
			),
			_ => throw new InvalidOperationException("Unhandled result type"),
		};
	}

	private static async Task<Ok<GetTenantRoleByIdResponse>> _CompleteAsync(
		UpdateTenantRoleResult.Success success,
		UpdateTenantRoleArgs args,
		IRequestAuthContext authContext,
		IAuditLogService auditLogService,
		CancellationToken cancellationToken
	) {
		var changedFields = success.PreviousRole.ChangedFields(success.Role, args);
		if (changedFields.Count > 0) {
			var account = authContext.GetRequiredStaffAccount();

			await auditLogService.LogAsync(
				new CreateAuditLogArgs(
					UserId: account.UserId,
					Action: RoleAuditActions.Tenant.Role.Updated,
					TargetId: args.RoleId,
					Details: new {
						TenantId = args.TenantId,
						RoleId = args.RoleId,
						RoleName = success.Role.Name,
						IsDefault = success.Role.IsDefault,
						ChangedFields = changedFields
					}
				),
				cancellationToken
			);
		}

		return TypedResults.Ok(new GetTenantRoleByIdResponse {
			Role = success.Role
		});
	}
}
