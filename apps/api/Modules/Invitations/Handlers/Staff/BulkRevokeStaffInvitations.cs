using System.ComponentModel.DataAnnotations;
using System.Text.Json;

using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Bulk;
using PublyApp.Api.Lib.Validation;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Invitations.Audit;
using PublyApp.Api.Modules.Invitations.Services;

namespace PublyApp.Api.Modules.Invitations.Handlers.Staff;

public sealed class BulkRevokeStaffInvitationsBody {
	[Required]
	public JsonElement InvitationIds { get; init; }
}

public sealed class BulkRevokeStaffInvitationsBodyValidator
	: BulkGuidIdsValidator<BulkRevokeStaffInvitationsBody> {
	public BulkRevokeStaffInvitationsBodyValidator()
		: base(x => x.InvitationIds, "invitationIds", "invitationId") {
	}
}

public sealed class BulkRevokeStaffInvitations {
	public static Task<Ok<BulkStaffInvitationActionResult>> Handle(
		[FromBody] BulkRevokeStaffInvitationsBody body,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] IInvitationRevokeService invitationRevokeService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] ILogger<BulkRevokeStaffInvitations> logger,
		CancellationToken cancellationToken = default
	) {
		// Resolve the staff principal before the mutation, as this handler always did.
		_ = authContext.GetRequiredStaffAccount();

		return BulkActionRunner.RunAsync(
			body.InvitationIds,
			new BulkActionOptions<
				BulkStaffInvitationActionResult, BulkStaffInvitationActionResult
			>(
				Operation: invitationRevokeService.BulkRevokeStaffInvitationsAsync,
				// This action never emitted a completion log; keep its logs unchanged.
				CompletedLogTemplate: null,
				SelectSucceededIds: (result, requestedIds) => BulkSucceededIds.ExceptFailed(
					requestedIds, result.FailedItems, item => item.InvitationId),
				// One audit row per succeeded id (bulk-action UX conventions §6);
				// audit logging is observability, so a failure never fails the response.
				WriteAuditAsync: BulkActionAudits.PerTarget<BulkStaffInvitationActionResult>(
					InvitationAuditActions.Invitation.Revoked,
					(log, exception, _, succeededCount) => log.LogError(
						exception,
						"Failed to write audit logs for bulk staff invitation revoke; "
							+ "{Count} entries lost.",
						succeededCount
					),
					_ => null
				),
				BuildResponse: result => result
			),
			auditLogService,
			authContext,
			logger,
			cancellationToken
		);
	}
}
