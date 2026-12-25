using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Lib;
using PublyApp.Api.Modules.Publishing.Services;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Lib;

namespace PublyApp.Api.Modules.Publishing.Jobs;

/// <summary>What a publish result means for the social account, whoever learnt the result.</summary>
internal sealed class PublicationAccountEffects {
	private readonly AppDbContext _Db;
	private readonly IPublicationStatusTransitionService _Transitions;

	public PublicationAccountEffects(AppDbContext db, IPublicationStatusTransitionService transitions) {
		this._Db = db;
		this._Transitions = transitions;
	}

	public async Task PauseForAccountAsync(
		Publication publication,
		string rawCause,
		CancellationToken cancellationToken,
		PublicationFailureDetail progress = default
	) {
		// A disconnect the user chose is stored as such, with no free-text cause: the translated
		// reason says it (the disconnect itself already paused the account's other rows).
		if (await this._Db.SocialAccount.AnyAsync(
			a => a.Id == publication.SocialAccountId && a.Status == SocialAccountStatus.Revoked,
			cancellationToken
		)) {
			await this._Transitions.MarkPausedAsync(
				new MarkPublicationPausedArgs(
					publication.GetRequiredId(),
					publication.TenantId,
					null,
					PublicationFailureCategory.Reconnect,
					PublicationFailureReason.AccountDisconnected,
					progress
				),
				cancellationToken
			);
			return;
		}

		var cause = LastErrorSanitiser.Sanitize(rawCause) ?? rawCause;
		await this._Transitions.MarkPausedAsync(
			new MarkPublicationPausedArgs(
				publication.GetRequiredId(),
				publication.TenantId,
				cause,
				PublicationFailureCategory.Reconnect,
				PublicationFailureReason.AccountNeedsReconnect,
				progress
			),
			cancellationToken
		);
		await this.FlagNeedsReconnectAsync(publication.SocialAccountId, cause, cancellationToken);

		// C4: sibling-pause sweep — the account's other scheduled rows must not sit
		// queued behind broken credentials. Same sanitised cause everywhere. All moves
		// go through the transition service, so the architecture writer-scan stays green.
		var siblings = await this._Db.Publication
			.Where(p => p.SocialAccountId == publication.SocialAccountId
				&& p.Status == PublicationStatus.Scheduled)
			.ToListAsync(cancellationToken);
		foreach (var sibling in siblings) {
			await this._Transitions.MarkPausedAsync(
				new MarkPublicationPausedArgs(
					sibling.GetRequiredId(),
					publication.TenantId,
					cause,
					PublicationFailureCategory.Reconnect,
					PublicationFailureReason.AccountNeedsReconnect
				),
				cancellationToken
			);
		}
	}

	public async Task StampLastSuccessAsync(
		Guid socialAccountId,
		CancellationToken cancellationToken
	) {
		var account = await this._Db.SocialAccount.SingleOrDefaultAsync(
			candidate => candidate.Id == socialAccountId && !candidate.IsDeleted,
			cancellationToken
		);
		if (account is null) {
			return;
		}

		account.RecordSuccess(DateTime.UtcNow);
		await this._Db.SaveChangesAsync(cancellationToken);
	}

	public async Task FlagNeedsReconnectAsync(
		Guid socialAccountId,
		string sanitisedCause,
		CancellationToken cancellationToken
	) {
		var account = await this._Db.SocialAccount.SingleOrDefaultAsync(
			candidate => candidate.Id == socialAccountId && !candidate.IsDeleted,
			cancellationToken
		);
		// A disconnect the user chose (Revoked) is never downgraded (entity rule).
		if (account is null || !account.MarkNeedsReconnect(sanitisedCause)) {
			return;
		}

		// A key is for the publication's screen only: the account says it with its own reason code.
		if (sanitisedCause == AggregatorFailureKeys.AccountMustReconnect) {
			account.LastError = null;
			account.FailureReason = SocialAccountFailureReason.AggregatorNeedsReconnection;
		}

		await this._Db.SaveChangesAsync(cancellationToken);
	}
}
