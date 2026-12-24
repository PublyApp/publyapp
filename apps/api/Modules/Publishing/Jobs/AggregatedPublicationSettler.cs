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
		string? sentKey = null
	) {
		await using var transaction = await this._Db.Database.BeginTransactionAsync(cancellationToken);
		await this.SettleInTransactionAsync(publicationId, aggregatorPostId, result, cancellationToken, sentKey);
		await transaction.CommitAsync(cancellationToken);
	}

	/// <summary>For a caller that already holds the transaction the row lock needs.</summary>
	/// <param name="sentKey">The key the post was sent under, when the answer says it.</param>
	public async Task SettleInTransactionAsync(
		Guid publicationId,
		string aggregatorPostId,
		PublishResult result,
		CancellationToken cancellationToken,
		string? sentKey = null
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
			&& AggregatedPublicationSettler._Accepts(publication, aggregatorPostId, result, sentKey)) {
			if (result.SpendsKey) {
				// Saved with the status change below.
				publication.SpendIdempotencyKey();
			}

			await this._ApplyAsync(publication, aggregatorPostId, result, cancellationToken);
		} else if (publication?.Status == PublicationStatus.Published
			&& result is not (PublishResult.Published or PublishResult.Pending or PublishResult.Ambiguous)) {
			// ponytail: Published stays final; the aggregator can take a success back, so leave a trace.
			this._Logger.LogWarning(
				"Publication {PublicationId} is published, but its aggregator now reports {Result}",
				publicationId,
				result.GetType().Name
			);
		}
	}

	private static bool _Accepts(
		Publication publication, string aggregatorPostId, PublishResult result, string? sentKey
	) {
		// With no post id stored, only the key tells this send from an earlier, failed one.
		if (publication.AggregatorPostId is { } known
			? known != aggregatorPostId
			: sentKey != publication.IdempotencyKey) {
			return false;
		}

		// With no post id stored yet, the publish run still owns the row: only a proof that the
		// post is online may overtake it.
		if (result is PublishResult.Published) {
			return publication.Status is PublicationStatus.InProgress or PublicationStatus.Paused;
		}

		return publication.AwaitsAggregator()
			|| (publication is { Status: PublicationStatus.Paused, AggregatorPostId: not null }
				&& publication.FailureCategory == PublicationFailureCategory.NeedsReview);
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
						aggregatorPostId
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
