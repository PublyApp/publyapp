using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.SystemNotices.Audit;
using PublyApp.Api.Modules.SystemNotices.Services;

namespace PublyApp.Api.Modules.SystemNotices.Handlers.Staff;

public sealed class DeleteSystemNotice {
	public static async Task<Results<
		Ok<ApiResponse>,
		AppNotFoundHttpResult,
		AppBadRequestHttpResult
	>> Handle(
		[FromRoute] string noticeId,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] ISystemNoticeService systemNoticeService,
		[FromServices] IAuditLogService auditLogService,
		CancellationToken cancellationToken = default
	) {
		var account = authContext.GetRequiredStaffAccount();

		if (!Guid.TryParse(noticeId, out var noticeIdGuid)) {
			return TypedProblems.BadRequest(
				"Invalid noticeId",
				ResponseKeys.MalformedId
			);
		}

		var deleted = await systemNoticeService.DeleteAsync(
			noticeIdGuid, cancellationToken
		);

		if (!deleted) {
			return TypedProblems.NotFound(
				"System notice not found",
				ResponseKeys.SystemNoticeNotFound
			);
		}

		await auditLogService.LogAsync(
			new CreateAuditLogArgs(
				UserId: account.UserId,
				Action: SystemNoticeAuditActions.System.Notice.Deleted,
				TargetId: noticeIdGuid
			),
			cancellationToken
		);

		return TypedResults.Ok(
			ApiResponse.Create(
				"System notice deleted successfully",
				ResponseKeys
					.SystemNoticeDeletedSuccessfully
			)
		);
	}
}
