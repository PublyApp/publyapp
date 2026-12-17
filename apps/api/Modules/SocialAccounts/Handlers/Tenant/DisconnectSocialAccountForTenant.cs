using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;

using PublyApp.Api.Lib;
using PublyApp.Api.Lib.ProblemResults;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Services;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Services;
using PublyApp.Api.Modules.SocialAccounts.Audit;
using PublyApp.Api.Modules.SocialAccounts.Providers.Mastodon;
using PublyApp.Api.Modules.SocialAccounts.Services;

namespace PublyApp.Api.Modules.SocialAccounts.Handlers.Tenant;

public sealed class DisconnectSocialAccountForTenant {
	public static async Task<Results<
		Ok<ApiResponse>,
		AppBadRequestHttpResult,
		AppNotFoundHttpResult
	>> Handle(
		[FromRoute] string socialAccountId,
		[FromServices] IRequestAuthContext authContext,
		[FromServices] SocialAccountService socialAccountService,
		[FromServices] MastodonOAuthService mastodonOAuthService,
		[FromServices] IAuditLogService auditLogService,
		[FromServices] IPublicationQueueService publicationQueueService,
		[FromServices] IPublicationStatusTransitionService transitions,
		CancellationToken cancellationToken = default
	) {
		if (!Guid.TryParse(authContext.TenantId, out var tenantId)) {
			throw new InvalidOperationException(
				$"{nameof(authContext.TenantId)} is not a GUID"
			);
		}

		var account = authContext.GetRequiredTenantAccount();

		if (!Guid.TryParse(socialAccountId, out var accountId)) {
			return TypedProblems.BadRequest(
				"Invalid socialAccountId",
				ResponseKeys.MalformedId
			);
		}

		// Captured while the token still exists; the revoke itself runs AFTER the
		// local disconnect (below), so a dead instance never blocks it.
		var revocation = await mastodonOAuthService.PrepareRevocationAsync(accountId, cancellationToken);

		var serviceResult = await socialAccountService.DisconnectForTenantAsync(
			accountId, cancellationToken
		);

		if (serviceResult is DisconnectSocialAccountResult.NotFound) {
			return TypedProblems.NotFound(
				"Social account not found",
				ResponseKeys.SocialAccountNotFound
			);
		}

		if (serviceResult is DisconnectSocialAccountResult.Disconnected disconnected) {
			// C4 pause-on-disconnect: every non-terminal row of the account stops —
			// future and past instants alike — with a plain-word stored cause.
			// Loop of single transactions is acceptable at banner scale.
			var queueRows = await publicationQueueService.FindNonTerminalForAccountAsync(
				new FindPublicationsOfAccountArgs(tenantId, accountId),
				cancellationToken
			);
			foreach (var (publicationId, _, _) in queueRows) {
				await transitions.MarkPausedAsync(
					new MarkPublicationPausedArgs(
						publicationId,
						tenantId,
						null,
						PublicationFailureCategory.Reconnect,
						PublicationFailureReason.AccountDisconnected
					),
					cancellationToken
				);
			}

			await mastodonOAuthService.RevokeBestEffortAsync(revocation, cancellationToken);

			await auditLogService.LogAsync(
				new CreateAuditLogArgs(
					UserId: account.UserId,
					Action: SocialAccountAuditActions.Socialaccount.Disconnected,
					TargetId: accountId,
					Details: new {
						TenantId = tenantId,
						disconnected.Account.DisplayHandle,
						disconnected.Account.ExternalAccountId,
					}
				),
				cancellationToken
			);

			return TypedResults.Ok(
				ApiResponse.Create(
					"Social account disconnected and stored secret erased",
					ResponseKeys.SocialAccountDisconnectedSuccess
				)
			);
		}

		throw new InvalidOperationException(
			"Unhandled result type"
		);
	}
}
