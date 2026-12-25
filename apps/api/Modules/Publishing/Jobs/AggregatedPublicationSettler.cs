using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Providers;
using PublyApp.Api.Modules.Publishing.Services;
using PublyApp.Api.Modules.SocialAccounts.Lib;

namespace PublyApp.Api.Modules.Publishing.Jobs;

/// <summary>
/// Applies what an aggregator says about a post it was processing, whichever way the answer
/// arrived. Safe to repeat and to call out of order: the row is locked, and an answer about a
/// settled row or about another post changes nothing. The caller's context names the tenant.
/// </summary>
public sealed class AggregatedPublicationSettler {
	private readonly AppDbContext _Db;
	private readonly IPublicationStatusTransitionService _Transitions;
	private readonly PublicationAccountEffects _Accounts;
	private readonly ILogger<AggregatedPublicationSettler> _Logger;

	public AggregatedPublicationSettler(
		AppDbContext db,
		IPublicationStatusTransitionService transitions,
		ILogger<AggregatedPublicationSettler> logger
	) {
		this._Logger = logger;
		this._Db = db;
		this._Transitions = transitions;
		this._Accounts = new PublicationAccountEffects(db, transitions);
	}

	public async Task SettleAsync(
		Guid publicationId,
		string aggregatorPostId,
		PublishResult result,
		CancellationToken cancellationToken,
		bool ownSend = false
	) {
		await using var transaction = await this._Db.Database.BeginTransactionAsync(cancellationToken);
		await this.SettleInTransactionAsync(publicationId, aggregatorPostId, result, cancellationToken, ownSend);
		await transaction.CommitAsync(cancellationToken);
	}

	/// <summary>For a caller that already holds the transaction the row lock needs.</summary>
	/// <param name="ownSend">
	/// The post itself names this publication: it is one of its sends, maybe an earlier one.
	/// </param>
	public async Task SettleInTransactionAsync(
		Guid publicationId,
		string aggregatorPostId,
		PublishResult result,
		CancellationToken cancellationToken,
		bool ownSend = false
	) {
		this._Db.RequireTenantScope();
		var tenantId = this._Db.TenantId;
		await this._Db.Database
			.SqlQuery<Guid>($"""
				SELECT id AS "Value" FROM publications
				WHERE id = {publicationId} AND tenant_id = {tenantId} AND is_deleted = false
				FOR UPDATE
				""")
			.ToListAsync(cancellationToken);
		// Read under the lock, so of two answers at once the second sees what the first wrote.
		var publication = await this._Db.Publication.SingleOrDefaultAsync(
			candidate => candidate.Id == publicationId && !candidate.IsDeleted, cancellationToken
		);
		if (publication is not null
			&& await this._AcceptsAsync(publication, aggregatorPostId, result, ownSend, cancellationToken)) {
			if (result.SpendsKey) {
				// Saved with the status change below.
				publication.SpendIdempotencyKey();
			}

			await this._ApplyAsync(publication, aggregatorPostId, result, cancellationToken);
		} else if (publication is not null
			&& AggregatedPublicationSettler._Contradicts(publication, aggregatorPostId, result, ownSend)) {
			// ponytail: a trace only; nobody can undo a post that went out twice or was taken back.
			this._Logger.LogWarning(
				"Publication {PublicationId} is {Status}, but its aggregator now reports {Result} for post {PostId}",
				publicationId,
				publication.Status,
				result.GetType().Name,
				aggregatorPostId
			);
		}
	}

	// A success taken back, or a second post online.
	private static bool _Contradicts(
		Publication publication, string aggregatorPostId, PublishResult result, bool ownSend
	) {
		return result is PublishResult.Published
			? ownSend && (publication.Status != PublicationStatus.Published
				|| publication.AggregatorPostId != aggregatorPostId)
			: publication.Status == PublicationStatus.Published
				&& publication.AggregatorPostId == aggregatorPostId
				&& result is not (PublishResult.Pending or PublishResult.Ambiguous { SpendsKey: false });
	}

	private async Task<bool> _AcceptsAsync(
		Publication publication,
		string aggregatorPostId,
		PublishResult result,
		bool ownSend,
		CancellationToken cancellationToken
	) {
		if (result is PublishResult.Published && ownSend) {
			// Any send of this publication that is online ends it, so nothing is sent again. A
			// failed row whose place a newer publication took cannot take it back.
			return publication.Status != PublicationStatus.Published
				&& (publication.Status != PublicationStatus.Failed
					|| !await this._PlaceIsTakenAsync(publication, cancellationToken));
		}

		// With no post id stored yet, the publish run still owns the row: only a proof that the
		// post is online may overtake it.
		return result is PublishResult.Published
			? (publication.AggregatorPostId is null || publication.AggregatorPostId == aggregatorPostId)
				&& publication.Status is PublicationStatus.InProgress or PublicationStatus.Paused
			: publication.AwaitsResultOf(aggregatorPostId);
	}

	private Task<bool> _PlaceIsTakenAsync(Publication publication, CancellationToken cancellationToken) {
		return this._Db.Publication.AsNoTracking().AnyAsync(
			other => other.PostId == publication.PostId
				&& other.SocialAccountId == publication.SocialAccountId
				&& other.Id != publication.Id
				&& !other.IsDeleted
				&& other.Status != PublicationStatus.Failed,
			cancellationToken
		);
	}

	private async Task _ApplyAsync(
		Publication publication,
		string aggregatorPostId,
		PublishResult result,
		CancellationToken cancellationToken
	) {
		switch (result) {
			case PublishResult.Published published:
				await this._CloseJournalAsync(publication, SubmissionState.Accepted, cancellationToken);
				await this._Transitions.MarkPublishedAsync(
					new MarkPublicationPublishedArgs(
						publication.GetRequiredId(),
						publication.TenantId,
						published.RecordId,
						published.RecordUrl,
						aggregatorPostId,
						SeenOnline: true
					),
					cancellationToken
				);
				await this._Accounts.StampLastSuccessAsync(publication.SocialAccountId, cancellationToken);
				return;
			case PublishResult.AccountFailure account:
				await this._CloseJournalAsync(publication, SubmissionState.Rejected, cancellationToken);
				await this._Accounts.PauseForAccountAsync(publication, account.Cause, cancellationToken);
				return;
			case PublishResult.ContentFailure content:
				await this._FailAsync(
					publication,
					content.Cause,
					PublicationFailureCategory.FixContent,
					PublicationFailureReason.ContentRefused,
					cancellationToken
				);
				return;
			case PublishResult.TransientFailure transient:
				await this._FailAsync(
					publication, transient.Cause, PublicationFailureCategory.RetryLater, null, cancellationToken
				);
				return;
			// The member fixes the connection, then retries or confirms the post by hand.
			case PublishResult.ConnectionFailure connection:
				await this._ParkAsync(publication, connection.Cause, cancellationToken);
				return;
			case PublishResult.Pending pending:
				await this._ParkAsync(publication, pending.Cause, cancellationToken);
				return;
			case PublishResult.Ambiguous ambiguous:
				await this._ParkAsync(publication, ambiguous.Cause, cancellationToken);
				return;
			default:
				throw new InvalidOperationException(
					$"Unhandled PublishResult kind '{result.GetType().Name}'."
				);
		}
	}

	// Staged only: the transition that follows saves both.
	private Task _CloseJournalAsync(
		Publication publication,
		SubmissionState state,
		CancellationToken cancellationToken
	) {
		return PublicationStatusTransitionService.CloseOpenAttemptsAsync(
			this._Db, publication.GetRequiredId(), state, cancellationToken
		);
	}

	// A parked row cannot become Failed: it stays paused and learns the real cause.
	private async Task _FailAsync(
		Publication publication,
		string rawCause,
		PublicationFailureCategory category,
		PublicationFailureReason? reason,
		CancellationToken cancellationToken
	) {
		// An earlier try that may be online keeps the post out of Failed: the member checks first.
		if (await PublicationStatusTransitionService.HasEarlierOpenAttemptAsync(
				this._Db, publication.GetRequiredId(), cancellationToken
			)) {
			await this._ParkAsync(publication, rawCause, cancellationToken);
			return;
		}

		await this._CloseJournalAsync(publication, SubmissionState.Rejected, cancellationToken);
		var id = publication.GetRequiredId();
		var cause = LastErrorSanitiser.Sanitize(rawCause) ?? rawCause;
		_ = publication.Status == PublicationStatus.Paused
			? await this._Transitions.MarkPausedAsync(
				new MarkPublicationPausedArgs(id, publication.TenantId, cause, category, reason), cancellationToken
			)
			: await this._Transitions.MarkFailedAsync(
				new MarkPublicationFailedArgs(id, publication.TenantId, cause, category, reason), cancellationToken
			);
	}

	// The post may still be online: the journal stays open and the member decides.
	private Task _ParkAsync(Publication publication, string rawCause, CancellationToken cancellationToken) {
		return this._Transitions.MarkPausedAsync(
			new MarkPublicationPausedArgs(
				publication.GetRequiredId(),
				publication.TenantId,
				LastErrorSanitiser.Sanitize(rawCause) ?? rawCause,
				PublicationFailureCategory.NeedsReview,
				PublicationFailureReason.AlreadyMaybePublished
			),
			cancellationToken
		);
	}
}
