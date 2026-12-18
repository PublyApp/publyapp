using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Infrastructure.Jobs;
using PublyApp.Api.Infrastructure.Storage;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Lib;
using PublyApp.Api.Modules.Publishing.Providers;
using PublyApp.Api.Modules.Publishing.Providers.Capabilities;
using PublyApp.Api.Modules.Publishing.Services;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Lib;
using PublyApp.Api.Modules.SocialAccounts.Services;
using PublyApp.Api.Modules.Tenants.Entities;

namespace PublyApp.Api.Modules.Publishing.Jobs;

/// <summary>
/// Worker-side execution of <c>publishing.publish-publication.v1</c> (Epic D §3/D1).
/// At-least-once contract: the deterministic idempotency key makes any re-run collide
/// with an already-created remote record instead of duplicating it, and EVERY status
/// write goes through the single transition service. Each classified failure maps to
/// exactly one domain outcome: account failure pauses the publication and flags the
/// account NeedsReconnect (terminal, no retry), content failure fails without retry,
/// transient failures return to the engine's backoff until the ceiling — then the
/// publication is failed and the account is flagged while the engine dead-letters (on an
/// aggregator route the account stays Active: the connection is the actionable state).
/// </summary>
public sealed class PublishPublicationJobHandler : IJobHandler {
	private readonly AppDbContext _Db;
	private readonly IFileStorage _FileStorage;
	private readonly ISocialPublishService _SocialPublish;
	private readonly ISocialSessionProvider _SocialSessionProvider;
	private readonly IPublicationStatusTransitionService _Transitions;
	private readonly IPublishAttemptJournal _Journal;
	private readonly IProviderAvailability _ProviderAvailability;
	private readonly IAggregatorKeyStore _KeyStore;

	public PublishPublicationJobHandler(
		AppDbContext db,
		IFileStorage fileStorage,
		ISocialPublishService socialPublish,
		ISocialSessionProvider socialSessionProvider,
		IPublicationStatusTransitionService transitions,
		IPublishAttemptJournal journal,
		IProviderAvailability providerAvailability,
		IAggregatorKeyStore keyStore
	) {
		this._Db = db;
		this._FileStorage = fileStorage;
		this._SocialPublish = socialPublish;
		this._SocialSessionProvider = socialSessionProvider;
		this._Transitions = transitions;
		this._Journal = journal;
		this._ProviderAvailability = providerAvailability;
		this._KeyStore = keyStore;
	}

	public string JobType {
		get { return PublishingJobs.PublishPublicationV1.JobType; }
	}

	/// <summary>Mutable state one run of <see cref="HandleAsync"/> threads through its steps.</summary>
	// Publication, Effective and Session are assigned by the first steps before any later step reads them.
#pragma warning disable CS8618
	private sealed class _Run {
		public Publication Publication { get; set; }
		public Guid PublicationId { get; set; }
		public EffectiveContent Effective { get; set; }
		public List<CompletedSegment> Completed { get; set; } = [];
		public int Total { get; set; }
		public SocialAccount? Account { get; set; }
		public List<List<PublishMedia>> Media { get; set; } = [];
		public SocialSession Session { get; set; }
		public DeliveryRoute? SessionRoute { get; set; }
		public List<string> Texts { get; set; } = [];
		public int? ResendPosition { get; set; }
		// The connection the publisher read the key from: the route snapshot names THIS one.
		public Guid? KeyConnectionId { get; set; }
		public int PublishedNow { get; set; }
		public Guid? OpenAttempt { get; set; }
		// The open write is the resend of an earlier doubtful one (#2886).
		public bool OpenIsResend { get; set; }
		// Set when reconcile confirmed a same-key resend: close the old journal row only
		// once the new pre-write journal row is about to commit (never before the key read).
		public bool SupersedeOnNextWrite { get; set; }

		public SocialProvider Provider {
			get { return this.Account?.Provider ?? SocialProvider.Bluesky; }
		}
	}
#pragma warning restore CS8618

	public async Task<JobOutcome> HandleAsync(
		JobContext context,
		CancellationToken cancellationToken
	) {
		var run = new _Run();
		var stop = await this._StartAsync(run, context, cancellationToken);
		stop ??= await this._ResolveContentAsync(run, cancellationToken);
		stop ??= await this._FinishIfSinglePostDeliveredAsync(run, cancellationToken);
		stop ??= await this._PauseIfOrganisationUnusableAsync(run, cancellationToken);
		stop ??= await this._PrecheckAsync(run, cancellationToken);
		stop ??= await this._LoadMediaAsync(run, cancellationToken);
		stop ??= await this._OpenSessionAsync(run, context, cancellationToken);
		stop ??= await this._ReconcileEarlierWritesAsync(run, context, cancellationToken);
		stop ??= await this._RefuseUnsupportedAsync(run, cancellationToken);
		stop ??= await this._ReopenForCurrentRouteAsync(run, context, cancellationToken);
		return stop ?? await this._PublishAsync(run, context, cancellationToken);
	}

	private async Task<JobOutcome?> _StartAsync(
		_Run run,
		JobContext context,
		CancellationToken cancellationToken
	) {
		var payload = context.DeserializePayload<PublishPublicationPayload>();

		var publication = await this._Db.Publication.SingleOrDefaultAsync(
			candidate => candidate.Id == payload.PublicationId && !candidate.IsDeleted,
			cancellationToken
		);
		if (publication is null) {
			return new JobOutcome.Cancelled("publication_not_found");
		}

		if (publication.Status is PublicationStatus.Published or PublicationStatus.Failed) {
			return new JobOutcome.Cancelled("publication_already_terminal");
		}

		run.Publication = publication;
		run.PublicationId = publication.GetRequiredId();
		if (!await this._Transitions.MarkInProgressAsync(
				new MarkPublicationInProgressArgs(run.PublicationId, publication.TenantId),
				cancellationToken
			)) {
			return new JobOutcome.Cancelled("publication_not_found");
		}

		return null;
	}

	/// <summary>
	/// #2886: a single post stores no segment result, so a worker that died between the
	/// provider's answer (journal row Accepted, record id kept) and MarkPublished leaves a row
	/// that looks unsent. That write is delivered: finish it instead of pausing or sending again.
	/// </summary>
	private async Task<JobOutcome?> _FinishIfSinglePostDeliveredAsync(
		_Run run,
		CancellationToken cancellationToken
	) {
		if (run.Total != 1 || run.Completed.Count > 0) {
			return null;
		}

		var accepted = await this._Db.PublishAttempt
			.AsNoTracking()
			.Where(attempt => attempt.PublicationId == run.PublicationId
				&& !attempt.IsDeleted
				&& attempt.SegmentPosition == 0
				&& attempt.SubmissionState == SubmissionState.Accepted
				&& attempt.ExternalRecordId != null)
			.OrderByDescending(attempt => attempt.CreatedAt)
			.FirstOrDefaultAsync(cancellationToken);
		return accepted is not { ExternalRecordId: { } recordId }
			? null
			: await this._SucceedAsync(
				run.Publication,
				recordId,
				accepted.ExternalUrl ?? "",
				run.Publication.AggregatorPostId,
				cancellationToken
			);
	}

	/// <summary>
	/// #1488: the organisation may have been suspended or deleted between the due scan and
	/// this run. Checked after the database reads and before any session, reconcile or
	/// provider call, so nothing goes out. Paused (not failed), so the member decides after
	/// reactivation. When an earlier write is unresolved (the post may already be online) the
	/// row is parked for review instead, as every other stop is: the member can then mark it
	/// as published. A retry of a parked row is the member's confirmed choice (#2176) and is
	/// sent without a new lookup; a retry of a plain paused row reconciles first.
	/// </summary>
	private async Task<JobOutcome?> _PauseIfOrganisationUnusableAsync(
		_Run run,
		CancellationToken cancellationToken
	) {
		var tenantId = run.Publication.TenantId;
		if (await this._Db.Tenant.Where(Tenant.IsUsable).AnyAsync(t => t.Id == tenantId, cancellationToken)) {
			return null;
		}

		// Every segment is already stored (the worker died before MarkPublished): nothing is left to send.
		if (run.Completed.Count >= run.Total && run.Completed.Find(segment => segment.Position == 0) is { } root) {
			return await this._SucceedAsync(
				run.Publication, root.RecordId, root.RecordUrl, run.Publication.AggregatorPostId, cancellationToken
			);
		}

		var progress = PublishPublicationJobHandler._Progress(run.Completed.Count, run.Total);
		if (await this._FindUnresolvedAsync(run.PublicationId, cancellationToken) is not null) {
			await this._ParkForReviewAsync(
				run.PublicationId,
				tenantId,
				null,
				cancellationToken,
				PublicationFailureReason.AlreadyMaybePublished,
				PublishPublicationJobHandler._ParkedDetail(progress)
			);
			return JobOutcome.Succeeded;
		}

		await this._Transitions.MarkPausedAsync(
			new MarkPublicationPausedArgs(
				run.PublicationId,
				tenantId,
				null,
				PublicationFailureCategory.RetryLater,
				PublicationFailureReason.OrganisationUnusable,
				progress
			),
			cancellationToken
		);
		return JobOutcome.Succeeded;
	}

	private async Task<JobOutcome?> _ResolveContentAsync(
		_Run run,
		CancellationToken cancellationToken
	) {
		var publication = run.Publication;
		var post = await this._Db.Post.SingleOrDefaultAsync(
			candidate => candidate.Id == publication.PostId && !candidate.IsDeleted,
			cancellationToken
		);
		if (post is null) {
			await this._FailOrParkAsync(
				new MarkPublicationFailedArgs(
					run.PublicationId,
					publication.TenantId,
					null,
					PublicationFailureCategory.FixContent,
					PublicationFailureReason.PostDeleted
				),
				cancellationToken
			);
			return JobOutcome.Succeeded;
		}

		// The EFFECTIVE content of this destination (post + its rendition, #2172): every
		// text, image and alt text below comes from here, never from the post directly.
		run.Effective = await RenditionResolver.ResolveForPublicationAsync(
			this._Db, run.PublicationId, post, cancellationToken
		);
		var storedResults = await this._Db.PublicationSegmentResult
			.AsNoTracking()
			.Where(result => result.PublicationId == run.PublicationId && !result.IsDeleted)
			.OrderBy(result => result.SegmentPosition)
			.ToListAsync(cancellationToken);
		run.Completed = storedResults
			.Select(result => new CompletedSegment(
				result.SegmentPosition,
				result.ExternalRecordId,
				result.ExternalCid,
				result.ExternalUrl
			))
			.ToList();
		run.Total = run.Effective.FollowUps.Count + 1;

		run.Account = await this._Db.SocialAccount
			.AsNoTracking()
			.Where(candidate => candidate.Id == publication.SocialAccountId && !candidate.IsDeleted)
			.SingleOrDefaultAsync(cancellationToken);
		return null;
	}

	/// <summary>
	/// Re-validate at dispatch (issue #2169): a body edited after scheduling may no longer
	/// fit the provider. Fails the publication with a plain content cause BEFORE any
	/// session/provider call.
	/// </summary>
	private async Task<JobOutcome?> _PrecheckAsync(
		_Run run,
		CancellationToken cancellationToken
	) {
		var targetAccount = run.Account;
		if (targetAccount is null) {
			return null;
		}

		if (!this._ProviderAvailability.IsEnabled(targetAccount.Provider)) {
			// The operator switched the provider off (#2184): nothing is sent. A plain
			// retry works once it is enabled again.
			return await this._FailRunAsync(
				run,
				null,
				PublicationFailureCategory.RetryLater,
				PublicationFailureReason.OperatorDisabled,
				cancellationToken,
				PublishPublicationJobHandler._Progress(run.Completed.Count, run.Total)
			);
		}

		var effective = run.Effective;
		var contentFailure = PublishValidationService.Validate(
			effective.Body,
			effective.ImageContentTypes,
			[ProviderCapabilityRegistry.Resolve(targetAccount)],
			effective.FollowUps,
			effective.ImageAltTexts,
			effective.FollowUpImageContentTypes
		);
		if (contentFailure is null) {
			return null;
		}

		return await this._FailRunAsync(
			run,
			contentFailure.Cause,
			PublicationFailureCategory.FixContent,
			PublicationFailureReason.PostUnpublishable,
			cancellationToken
		);
	}

	private async Task<JobOutcome> _FailRunAsync(
		_Run run,
		string? cause,
		PublicationFailureCategory category,
		PublicationFailureReason reason,
		CancellationToken cancellationToken,
		PublicationFailureDetail detail = default
	) {
		await this._FailOrParkAsync(
			new MarkPublicationFailedArgs(
				run.PublicationId, run.Publication.TenantId, cause, category, reason, detail
			),
			cancellationToken
		);
		return JobOutcome.Succeeded;
	}

	/// <summary>
	/// Resolve the image bytes before touching the account: a file gone from
	/// storage is a content failure naming the image, never retried (#2170).
	/// Segments a previous attempt already published are never sent again: their
	/// images are not read either.
	/// </summary>
	private async Task<JobOutcome?> _LoadMediaAsync(
		_Run run,
		CancellationToken cancellationToken
	) {
		var publishedPositions = run.Completed.Select(segment => segment.Position).ToHashSet();
		for (var position = 0; position < run.Total; position++) {
			var segmentMedia = new List<PublishMedia>();
			run.Media.Add(segmentMedia);
			if (publishedPositions.Contains(position)) {
				continue;
			}

			var missing = await this._ReadSegmentImagesAsync(run, position, segmentMedia, cancellationToken);
			if (missing is { } gone) {
				return await this._FailRunAsync(
					run,
					null,
					PublicationFailureCategory.FixContent,
					PublicationFailureReason.MediaMissing,
					cancellationToken,
					gone
				);
			}
		}

		return null;
	}

	/// <summary>Reads one segment's images into <paramref name="into"/>; returns which image is gone, if any.</summary>
	private async Task<PublicationFailureDetail?> _ReadSegmentImagesAsync(
		_Run run,
		int position,
		List<PublishMedia> into,
		CancellationToken cancellationToken
	) {
		var segmentAssets = run.Effective.ImagesAt(position);
		for (var index = 0; index < segmentAssets.Count; index++) {
			var content = await this._FileStorage.ReadAsync(
				segmentAssets[index].RelativePath, cancellationToken
			);
			if (content is null) {
				return new PublicationFailureDetail(position == 0 ? null : position + 1, null, index + 1);
			}

			into.Add(new PublishMedia {
				Content = content,
				ContentType = segmentAssets[index].ContentType,
				AltText = segmentAssets[index].AltText,
				WidthPx = segmentAssets[index].WidthPx,
				HeightPx = segmentAssets[index].HeightPx,
			});
		}

		return null;
	}

	// Reconcile needs the snapshot route's session; a publish after a route flip reopens the current one.
	private async Task<JobOutcome?> _OpenSessionAsync(
		_Run run,
		JobContext context,
		CancellationToken cancellationToken
	) {
		var stop = await this._OpenAsync(run, run.Publication.DeliveryRoute, context, cancellationToken);
		if (stop is null) {
			run.Texts = run.Effective.Texts.Select(TextCounter.Normalize).ToList();
		}

		return stop;
	}

	private Task<JobOutcome?> _ReopenForCurrentRouteAsync(
		_Run run,
		JobContext context,
		CancellationToken cancellationToken
	) {
		return run.Account is { } account && account.DeliveryRoute != run.SessionRoute
			? this._OpenAsync(run, account.DeliveryRoute, context, cancellationToken)
			: Task.FromResult<JobOutcome?>(null);
	}

	private async Task<JobOutcome?> _OpenAsync(
		_Run run,
		DeliveryRoute? route,
		JobContext context,
		CancellationToken cancellationToken
	) {
		var publication = run.Publication;
		if (run.Account is { } served && !this._SocialPublish.IsSupported(served.Provider, route ?? served.DeliveryRoute)) {
			// No session exists for this route (a native network with no integration): nothing can
			// have been written on it, and _RefuseUnsupportedAsync refuses the run after reconcile.
			run.Session = new SocialSession(string.Empty, string.Empty, string.Empty, string.Empty);
			run.SessionRoute = route ?? served.DeliveryRoute;
			return null;
		}

		var sessionResult = route is { } snapshot
			? await this._SocialSessionProvider.OpenSessionForRouteAsync(
				publication.SocialAccountId, snapshot, cancellationToken
			)
			: await this._SocialSessionProvider.OpenSessionAsync(
				publication.SocialAccountId, cancellationToken
			);
		if (sessionResult is SocialSessionResult.AccountFailure sessionAccount) {
			await this._PauseForAccountAsync(publication, sessionAccount.Cause, cancellationToken);
			return JobOutcome.Succeeded;
		}

		if (sessionResult is SocialSessionResult.Transient sessionTransient) {
			return await this._FailTransientAsync(
				publication, sessionTransient.Cause, context, cancellationToken
			);
		}

		if (sessionResult is not SocialSessionResult.Opened opened) {
			throw new InvalidOperationException(
				$"Unhandled SocialSessionResult kind '{sessionResult.GetType().Name}'."
			);
		}

		run.Session = opened.Session;
		run.SessionRoute = route ?? run.Account?.DeliveryRoute;
		return null;
	}

	/// <summary>
	/// A network with no integration on the account's current route is refused at lookup (#2739):
	/// the account is fine, so it is not flagged. It runs AFTER the reconcile of an earlier
	/// write, so a post an aggregator may already hold is adopted or parked first, never
	/// reported as unsupported.
	/// </summary>
	private async Task<JobOutcome?> _RefuseUnsupportedAsync(_Run run, CancellationToken cancellationToken) {
		if (run.Account is not { } account
			|| this._SocialPublish.IsSupported(account.Provider, account.DeliveryRoute)) {
			return null;
		}

		// Every segment is already on the provider (adopted by the reconcile): nothing is left to write.
		if (run.Completed.Count >= run.Total && run.Completed.Find(segment => segment.Position == 0) is { } root) {
			return await this._SucceedAsync(
				run.Publication, root.RecordId, root.RecordUrl, run.Publication.AggregatorPostId, cancellationToken
			);
		}

		return await this._FailRunAsync(
			run,
			null,
			PublicationFailureCategory.Unsupported,
			PublicationFailureReason.ProviderNotSupported,
			cancellationToken,
			PublishPublicationJobHandler._Progress(run.Completed.Count, run.Total)
		);
	}

	private async Task<JobOutcome?> _ReconcileEarlierWritesAsync(
		_Run run,
		JobContext context,
		CancellationToken cancellationToken
	) {
		// A journal row that never resolved means an earlier write may have landed
		// (timeout, crash, stale-job recovery): look BEFORE writing again (#2176).
		var unresolved = await this._FindUnresolvedAsync(run.PublicationId, cancellationToken);
		if (unresolved is not null) {
			return await this._ReconcileUnresolvedAsync(run, unresolved, context, cancellationToken);
		}

		// A re-issued publication has a NEW key: a write the failed one made but never
		// recorded would be sent again under it. Look under the old key first (#2181).
		return await this._ReconcilePredecessorAsync(
			run.Publication,
			run.Session,
			run.Provider,
			run.SessionRoute,
			run.Texts,
			run.Completed,
			context,
			cancellationToken
		);
	}

	private async Task<JobOutcome?> _ReconcileUnresolvedAsync(
		_Run run,
		UnresolvedAttempt unresolved,
		JobContext context,
		CancellationToken cancellationToken
	) {
		var publication = run.Publication;
		var reconciled = await this._SocialPublish.ReconcileAsync(
			new ReconcileRequest {
				PublicationId = run.PublicationId,
				IdempotencyKey = unresolved.IdempotencyKey,
				SegmentPosition = unresolved.SegmentPosition,
				Session = run.Session,
				Provider = run.Provider,
				DeliveryRoute = publication.DeliveryRoute,
				AggregatorKind = publication.AggregatorKind,
				AggregatorConnectionId = publication.AggregatorConnectionId,
				AggregatorPostId = publication.AggregatorPostId,
				TenantId = publication.TenantId,
				FirstAttemptAtUtc = unresolved.FirstAttemptAtUtc,
				ExpectedText = unresolved.SegmentPosition < run.Texts.Count
					? run.Texts[unresolved.SegmentPosition]
					: null,
			},
			cancellationToken
		);
		switch (reconciled) {
			case ReconcileResult.Found found:
				await this._AdoptFoundSegmentAsync(
					publication, unresolved.Id, found.Segment, cancellationToken
				);
				run.Completed.RemoveAll(segment => segment.Position == found.Segment.Position);
				run.Completed.Add(found.Segment);
				return null;
			case ReconcileResult.SafeToResend
				when publication.DeliveryRoute == DeliveryRoute.Aggregator
					&& run.Account?.DeliveryRoute != DeliveryRoute.Aggregator:
				// An aggregated write is never re-sent through the account's new native route.
				await this._ParkForReviewAsync(
					run.PublicationId,
					publication.TenantId,
					null,
					cancellationToken,
					PublicationFailureReason.LeftAggregator
				);
				return JobOutcome.Succeeded;
			case ReconcileResult.SafeToResend:
				// Deferred to the next OnBeforeWrite: only a fresh journal row (committed with
				// the route snapshot, after the key read succeeded) may close the old one.
				run.SupersedeOnNextWrite = true;
				run.ResendPosition = unresolved.SegmentPosition;
				return null;
			case ReconcileResult.NeedsReview review:
				await this._ParkForReviewAsync(run.PublicationId, publication.TenantId, review.Cause, cancellationToken);
				return JobOutcome.Succeeded;
			case ReconcileResult.Unavailable unavailable:
				return await this._RetryUnresolvedAsync(
					publication, unavailable.Cause, context, cancellationToken, null
				);
			default:
				throw new InvalidOperationException(
					$"Unhandled ReconcileResult kind '{reconciled.GetType().Name}'."
				);
		}
	}

	private async Task<JobOutcome> _PublishAsync(
		_Run run,
		JobContext context,
		CancellationToken cancellationToken
	) {
		var publication = run.Publication;
		var targetAccount = run.Account;
		var result = await this._SocialPublish.PublishAsync(
			new PublishRequest {
				PublicationId = run.PublicationId,
				IdempotencyKey = publication.IdempotencyKey,
				PostBody = run.Texts[0],
				ScheduledAtUtc = publication.ScheduledAtUtc,
				Session = run.Session,
				DeliveryRoute = targetAccount?.DeliveryRoute,
				TenantId = publication.TenantId,
				AggregatorKind = targetAccount?.AggregatorKind,
				// A resend reads the key of the connection the first write was snapshotted on.
				AggregatorConnectionId = run.ResendPosition is not null
					&& publication.DeliveryRoute == DeliveryRoute.Aggregator
						? publication.AggregatorConnectionId
						: null,
				OnAggregatorConnection = id => run.KeyConnectionId = id,
				Provider = run.Provider,
				Capability = targetAccount is null ? null : ProviderCapabilityRegistry.Resolve(targetAccount),
				Visibility = targetAccount?.DefaultVisibility ?? SocialPostVisibility.Public,
				Media = run.Media[0],
				FollowUpMedia = run.Media.Skip(1)
					.Select(set => (IReadOnlyList<PublishMedia>)set)
					.ToList(),
				FollowUpSegments = run.Texts.Skip(1).ToList(),
				CompletedSegments = run.Completed,
				ResendPosition = run.ResendPosition,
				OnBeforeWrite = (position, token) => this._BeginAttemptAsync(run, position, token),
				OnSegmentCompleted = (segment, token) => this._RecordSegmentAsync(run, segment, token),
			},
			cancellationToken
		);
		await this._ResolveOpenAttemptAsync(run, result, cancellationToken);

		var progress = PublishPublicationJobHandler._Progress(
			run.Completed.Count + run.PublishedNow, run.Total
		);
		return await this._MapResultAsync(run, result, progress, context, cancellationToken);
	}

	private async Task _BeginAttemptAsync(_Run run, int position, CancellationToken token) {
		var publication = run.Publication;
		var account = run.Account;
		var aggregated = account?.DeliveryRoute == DeliveryRoute.Aggregator;
		publication.DeliveryRoute = aggregated ? DeliveryRoute.Aggregator : DeliveryRoute.Native;
		publication.AggregatorKind = aggregated ? account?.AggregatorKind : null;
		publication.AggregatorConnectionId = aggregated ? run.KeyConnectionId : null;
		run.OpenIsResend = run.SupersedeOnNextWrite;
		run.OpenAttempt = await this._Journal.BeginAsync(
			new BeginPublishAttemptArgs(
				publication.TenantId,
				run.PublicationId,
				position,
				publication.Attempts,
				PublishAttemptJournal.Fingerprint(
					run.Texts[position],
					run.Effective.ImagesAt(position).Select(asset => asset.Id)
				),
				publication.IdempotencyKey
			),
			token
		);
		if (run.SupersedeOnNextWrite) {
			// Only now (new row committed, key read done) may the reconciled old row close.
			await this._Journal.SupersedeUnresolvedAsync(run.PublicationId, token, run.OpenAttempt);
			run.SupersedeOnNextWrite = false;
		}
	}

	private async Task _RecordSegmentAsync(_Run run, CompletedSegment segment, CancellationToken token) {
		this._Db.PublicationSegmentResult.Add(new PublicationSegmentResult {
			TenantId = run.Publication.TenantId,
			PublicationId = run.PublicationId,
			SegmentPosition = segment.Position,
			ExternalRecordId = segment.RecordId,
			ExternalCid = segment.Cid,
			ExternalUrl = segment.RecordUrl,
		});
		await this._Db.SaveChangesAsync(token);
		run.PublishedNow += 1;
		if (run.OpenAttempt is { } done) {
			await this._Journal.ResolveAsync(
				new ResolvePublishAttemptArgs(
					done, SubmissionState.Accepted, segment.RecordId, segment.RecordUrl
				),
				token
			);
			run.OpenAttempt = null;
		}
	}

	private async Task<JobOutcome> _MapResultAsync(
		_Run run,
		PublishResult result,
		PublicationFailureDetail progress,
		JobContext context,
		CancellationToken cancellationToken
	) {
		var publication = run.Publication;
		switch (result) {
			case PublishResult.Published published:
				return await this._SucceedAsync(
					publication, published.RecordId, published.RecordUrl, published.AggregatorPostId, cancellationToken
				);
			case PublishResult.AlreadyExistsTreatedAsPublished alreadyExists:
				return await this._SucceedAsync(
					publication, alreadyExists.RecordId, alreadyExists.RecordUrl, null, cancellationToken
				);
			case PublishResult.ContentFailure content:
				return await this._FailRunAsync(
					run,
					content.Cause,
					PublicationFailureCategory.FixContent,
					PublicationFailureReason.ContentRefused,
					cancellationToken,
					progress
				);
			case PublishResult.NotSupported:
				return await this._FailRunAsync(
					run,
					null,
					PublicationFailureCategory.Unsupported,
					PublicationFailureReason.ProviderNotSupported,
					cancellationToken,
					progress
				);
			case PublishResult.AccountFailure account:
				await this._PauseForAccountAsync(publication, account.Cause, cancellationToken, progress);
				return JobOutcome.Succeeded;
			// The organisation's connection is the problem, not the account: never flip it.
			case PublishResult.ConnectionFailure connection:
				await this._PauseForConnectionAsync(
					publication, connection.Cause, connection, cancellationToken, progress
				);
				return JobOutcome.Succeeded;
			case PublishResult.Ambiguous ambiguous:
				return await this._RetryUnresolvedAsync(
					publication, ambiguous.Cause, context, cancellationToken, ambiguous.RetryAfter, progress
				);
			case PublishResult.TransientFailure transient:
				return await this._FailTransientAsync(
					publication, transient.Cause, context, cancellationToken, transient.RetryAfter, progress
				);
			default:
				throw new InvalidOperationException(
					$"Unhandled PublishResult kind '{result.GetType().Name}'."
				);
		}
	}

	/// <summary>
	/// For the next segment to write, asks the provider about the writes that earlier,
	/// failed publications of the same post and account may have made under THEIR keys
	/// without ever recording them (journal rows still NotSent, Unknown or Superseded, with
	/// no stored result): a record found is adopted as this publication's segment, an absent
	/// one is safe to write, and an uncertain answer parks the publication for review
	/// instead of risking a duplicate. Each lookup carries the EARLIER publication's route
	/// snapshot, never this one's (spec N9). Returns the job outcome when the run must stop.
	/// </summary>
	// The session of the route that made the EARLIER write; if it cannot open nobody can vouch
	// for that write: retry a transient failure, park anything else for review.
	private async Task<(SocialSession? Session, JobOutcome? Stop)> _OpenEntrySessionAsync(
		Publication publication,
		SocialSession session,
		DeliveryRoute? sessionRoute,
		DeliveryRoute? entryRoute,
		JobContext context,
		CancellationToken cancellationToken
	) {
		if (entryRoute is not { } route || route == sessionRoute) {
			return (session, null);
		}

		var opened = await this._SocialSessionProvider.OpenSessionForRouteAsync(
			publication.SocialAccountId, route, cancellationToken
		);
		if (opened is SocialSessionResult.Opened ready) {
			return (ready.Session, null);
		}

		if (opened is SocialSessionResult.Transient transient) {
			return (null, await this._RetryUnresolvedAsync(
				publication, transient.Cause, context, cancellationToken, null
			));
		}

		var accountFailure = opened as SocialSessionResult.AccountFailure;
		await this._ParkForReviewAsync(
			publication.GetRequiredId(),
			publication.TenantId,
			accountFailure?.Cause,
			cancellationToken,
			accountFailure is null
				? PublicationFailureReason.CannotConfirm
				: PublicationFailureReason.AlreadyMaybePublished
		);
		return (null, JobOutcome.Succeeded);
	}

	private async Task<JobOutcome?> _ReconcilePredecessorAsync(
		Publication publication,
		SocialSession session,
		SocialProvider provider,
		DeliveryRoute? sessionRoute,
		IReadOnlyList<string> effectiveTexts,
		List<CompletedSegment> completedSegments,
		JobContext context,
		CancellationToken cancellationToken
	) {
		var done = completedSegments.Select(segment => segment.Position).ToHashSet();
		var next = 0;
		while (done.Contains(next)) {
			next += 1;
		}

		if (next >= effectiveTexts.Count) {
			return null;
		}

		var publicationId = publication.GetRequiredId();
		var attempts = await (
			from attempt in this._Db.PublishAttempt.AsNoTracking()
			join earlier in this._Db.Publication.AsNoTracking()
				on attempt.PublicationId equals earlier.Id
			where earlier.PostId == publication.PostId
				&& earlier.SocialAccountId == publication.SocialAccountId
				&& earlier.Id != publicationId
				&& earlier.CreatedAt < publication.CreatedAt
				&& (earlier.Status == PublicationStatus.Failed || earlier.IsDeleted)
				&& attempt.SegmentPosition == next
				&& !attempt.IsDeleted
			// The snapshot that matters is the EARLIER publication's, the one that made
			// the write: reconcile follows it, never this publication's route (spec N9).
			select new {
				Attempt = attempt,
				earlier.DeliveryRoute,
				earlier.AggregatorKind,
				earlier.AggregatorConnectionId,
				earlier.AggregatorPostId,
			}
		).ToListAsync(cancellationToken);
		var recorded = await (
			from result in this._Db.PublicationSegmentResult.AsNoTracking()
			where result.SegmentPosition == next
				&& !result.IsDeleted
				&& attempts.Select(entry => entry.Attempt.PublicationId).Contains(result.PublicationId)
			select result.PublicationId
		).ToListAsync(cancellationToken);
		var suspicious = attempts
			.Where(entry => entry.Attempt.SubmissionState is SubmissionState.NotSent
					or SubmissionState.Unknown
					or SubmissionState.Superseded
				&& !recorded.Contains(entry.Attempt.PublicationId))
			// One row per idempotency key: its FIRST attempt dates the dedupe window.
			.GroupBy(entry => entry.Attempt.IdempotencyKey)
			.Select(group => group.OrderBy(entry => entry.Attempt.CreatedAt).First())
			.OrderBy(entry => entry.Attempt.CreatedAt)
			.ToList();
		foreach (var entry in suspicious) {
			var (entrySession, stop) = await this._OpenEntrySessionAsync(
				publication, session, sessionRoute, entry.DeliveryRoute, context, cancellationToken
			);
			if (entrySession is null) {
				return stop;
			}

			var reconciled = await this._SocialPublish.ReconcileAsync(
				new ReconcileRequest {
					PublicationId = publicationId,
					IdempotencyKey = entry.Attempt.IdempotencyKey,
					SegmentPosition = next,
					Session = entrySession,
					Provider = provider,
					DeliveryRoute = entry.DeliveryRoute,
					AggregatorKind = entry.AggregatorKind,
					AggregatorConnectionId = entry.AggregatorConnectionId,
					AggregatorPostId = entry.AggregatorPostId,
					TenantId = publication.TenantId,
					FirstAttemptAtUtc = entry.Attempt.CreatedAt,
					ExpectedText = effectiveTexts[next],
					ResendUnderNewKey = true,
				},
				cancellationToken
			);
			switch (reconciled) {
				case ReconcileResult.Found found:
					this._Db.PublicationSegmentResult.Add(new PublicationSegmentResult {
						TenantId = publication.TenantId,
						PublicationId = publicationId,
						SegmentPosition = found.Segment.Position,
						ExternalRecordId = found.Segment.RecordId,
						ExternalCid = found.Segment.Cid,
						ExternalUrl = found.Segment.RecordUrl,
					});
					await this._Db.SaveChangesAsync(cancellationToken);
					completedSegments.Add(found.Segment);
					return null;
				case ReconcileResult.SafeToResend:
					break;
				case ReconcileResult.NeedsReview review:
					await this._ParkForReviewAsync(
						publicationId, publication.TenantId, review.Cause, cancellationToken
					);
					return JobOutcome.Succeeded;
				case ReconcileResult.Unavailable unavailable:
					return await this._RetryUnresolvedAsync(
						publication, unavailable.Cause, context, cancellationToken, null
					);
				default:
					throw new InvalidOperationException(
						$"Unhandled ReconcileResult kind '{reconciled.GetType().Name}'."
					);
			}
		}

		return null;
	}

	/// <summary>Records how the write that was just attempted ended, on its journal row.</summary>
	private async Task _ResolveOpenAttemptAsync(
		_Run run,
		PublishResult result,
		CancellationToken cancellationToken
	) {
		if (run.OpenAttempt is not { } id) {
			return;
		}

		(SubmissionState state, string? recordId, string? recordUrl) = result switch {
			PublishResult.Published published =>
				(SubmissionState.Accepted, published.RecordId, published.RecordUrl),
			PublishResult.AlreadyExistsTreatedAsPublished existing =>
				(SubmissionState.Accepted, existing.RecordId, existing.RecordUrl),
			PublishResult.Ambiguous => (SubmissionState.Unknown, null, null),
			// A status is confirmed live: a re-issue must still look for it, never post again.
			PublishResult.ContentFailure { StatusExists: true } => (SubmissionState.Unknown, null, null),
			// #2886: a refused resend says nothing about the write it replaced, which may be online:
			// it stays unresolved so cancel, new time and retry still look it up.
			_ when run.OpenIsResend => (SubmissionState.Unknown, null, null),
			_ => (SubmissionState.Rejected, null, null),
		};
		await this._Journal.ResolveAsync(
			new ResolvePublishAttemptArgs(id, state, recordId, recordUrl), cancellationToken
		);
	}

	/// <summary>A reconciled segment the provider already holds: store it and move on after it.</summary>
	private async Task _AdoptFoundSegmentAsync(
		Publication publication,
		Guid attemptId,
		CompletedSegment segment,
		CancellationToken cancellationToken
	) {
		var publicationId = publication.GetRequiredId();
		var stored = await this._Db.PublicationSegmentResult.AnyAsync(
			result => result.PublicationId == publicationId
				&& result.SegmentPosition == segment.Position
				&& !result.IsDeleted,
			cancellationToken
		);
		if (!stored) {
			this._Db.PublicationSegmentResult.Add(new PublicationSegmentResult {
				TenantId = publication.TenantId,
				PublicationId = publicationId,
				SegmentPosition = segment.Position,
				ExternalRecordId = segment.RecordId,
				ExternalCid = segment.Cid,
				ExternalUrl = segment.RecordUrl,
			});
		}

		await this._Db.SaveChangesAsync(cancellationToken);
		await this._Journal.ResolveAsync(
			new ResolvePublishAttemptArgs(
				attemptId, SubmissionState.Accepted, segment.RecordId, segment.RecordUrl
			),
			cancellationToken
		);
	}

	/// <summary>
	/// An earlier write is still unresolved (ambiguous answer, or the lookup itself
	/// failed): back off and look again; at the ceiling ask the user — never fail the
	/// publication, since Failed would free its slot for a second delivery.
	/// </summary>
	private async Task<JobOutcome> _RetryUnresolvedAsync(
		Publication publication,
		string rawCause,
		JobContext context,
		CancellationToken cancellationToken,
		TimeSpan? retryAfter,
		PublicationFailureDetail progress = default
	) {
		var cause = LastErrorSanitiser.Sanitize(rawCause) ?? rawCause;
		if (context.Attempts + 1 >= context.MaxAttempts) {
			await this._ParkForReviewAsync(
				publication.GetRequiredId(),
				publication.TenantId,
				cause,
				cancellationToken,
				PublicationFailureReason.AlreadyMaybePublished,
				progress
			);
			return JobOutcome.Succeeded;
		}

		return new JobOutcome.Retry(DelayOverride: retryAfter, Error: cause);
	}

	private async Task _ParkForReviewAsync(
		Guid publicationId,
		Guid tenantId,
		string? rawCause,
		CancellationToken cancellationToken,
		PublicationFailureReason reason = PublicationFailureReason.AlreadyMaybePublished,
		PublicationFailureDetail detail = default
	) {
		await this._Transitions.MarkPausedAsync(
			new MarkPublicationPausedArgs(
				publicationId,
				tenantId,
				LastErrorSanitiser.Sanitize(rawCause) ?? rawCause,
				PublicationFailureCategory.NeedsReview,
				reason,
				detail
			),
			cancellationToken
		);
	}

	/// <summary>
	/// The unresolved journal row that still blocks a write, if any. A row whose
	/// segment already has a stored result was delivered (the worker died between the
	/// two saves): it is closed as Accepted instead of blocking (#2176 F8).
	/// </summary>
	private async Task<UnresolvedAttempt?> _FindUnresolvedAsync(
		Guid publicationId,
		CancellationToken cancellationToken
	) {
		while (true) {
			var unresolved = await this._Journal.FindUnresolvedAsync(publicationId, cancellationToken);
			if (unresolved is null) {
				return null;
			}

			var stored = await this._Db.PublicationSegmentResult
				.AsNoTracking()
				.Where(result => result.PublicationId == publicationId
					&& result.SegmentPosition == unresolved.SegmentPosition
					&& !result.IsDeleted)
				.FirstOrDefaultAsync(cancellationToken);
			if (stored is null) {
				return unresolved;
			}

			await this._Journal.ResolveAsync(
				new ResolvePublishAttemptArgs(
					unresolved.Id, SubmissionState.Accepted, stored.ExternalRecordId, stored.ExternalUrl
				),
				cancellationToken
			);
		}
	}

	/// <summary>
	/// Every Failed move goes through here: Failed frees the (post, account) slot for a
	/// second delivery, so while a write may have landed the publication is parked as
	/// needs review instead. Returns true when it was parked.
	/// </summary>
	private async Task<bool> _FailOrParkAsync(
		MarkPublicationFailedArgs args,
		CancellationToken cancellationToken
	) {
		var unresolved = await this._FindUnresolvedAsync(args.PublicationId, cancellationToken);
		if (unresolved is not null) {
			await this._ParkForReviewAsync(
				args.PublicationId,
				args.TenantId,
				args.Cause,
				cancellationToken,
				PublicationFailureReason.AlreadyMaybePublished,
				PublishPublicationJobHandler._ParkedDetail(args.Detail)
			);
			return true;
		}

		await this._Transitions.MarkFailedAsync(args, cancellationToken);
		return false;
	}

	/// <summary>
	/// What a parked row keeps of the failure detail: the thread progress, which stays true
	/// whatever stopped the run. A lone image or segment number belongs to the original
	/// reason, which a parked row no longer carries, so it is dropped.
	/// </summary>
	private static PublicationFailureDetail _ParkedDetail(PublicationFailureDetail detail) {
		return detail.SegmentTotal is null
			? default
			: new PublicationFailureDetail(detail.Segment, detail.SegmentTotal);
	}

	/// <summary>
	/// Which segment of a thread failed ("segment 3 of 5"), empty for a plain post so a
	/// single-segment failure carries no numbers (#2171, #2653). The client words it.
	/// </summary>
	private static PublicationFailureDetail _Progress(int published, int total) {
		return total > 1 ? new PublicationFailureDetail(published + 1, total) : default;
	}

	/// <summary>
	/// Engine hook INSIDE the terminal (DLQ) transaction: a transient chain that
	/// exhausted its ceiling leaves the queue, so the account must hear about it.
	/// Skips silently when the domain moved on (publication gone or no longer Failed)
	/// rather than fighting a concurrent transition inside this transaction.
	/// </summary>
	public async Task OnTerminalFailureAsync(
		JobContext context,
		CancellationToken cancellationToken
	) {
		var payload = context.DeserializePayload<PublishPublicationPayload>();
		var publication = await this._Db.Publication.SingleOrDefaultAsync(
			candidate => candidate.Id == payload.PublicationId && !candidate.IsDeleted,
			cancellationToken
		);
		if (publication is null || publication.Status != PublicationStatus.Failed) {
			return;
		}

		// An aggregated route's transient outage is the connection's problem: the page and
		// its key are fine, so never remove it from every publish target (spec N11).
		if (await this._IsAggregatedAsync(publication, cancellationToken)) {
			return;
		}

		var cause =
			$"publishing kept failing; reconnect the account. Last cause: "
				+ $"{LastErrorSanitiser.Sanitize(context.LastError ?? "unknown error")}";
		await this._FlagAccountNeedsReconnectAsync(publication.SocialAccountId, cause, cancellationToken);
	}

	private async Task<bool> _IsAggregatedAsync(Publication publication, CancellationToken cancellationToken) {
		if (publication.DeliveryRoute == DeliveryRoute.Aggregator) {
			return true;
		}

		// The account may have moved route since the write: never flip it for either side.
		return await this._Db.SocialAccount
			.AsNoTracking()
			.Where(account => account.Id == publication.SocialAccountId)
			.Select(account => account.DeliveryRoute)
			.SingleOrDefaultAsync(cancellationToken) == DeliveryRoute.Aggregator;
	}

	private async Task<JobOutcome> _SucceedAsync(
		Publication publication,
		string recordId,
		string recordUrl,
		string? aggregatorPostId,
		CancellationToken cancellationToken
	) {
		await this._Transitions.MarkPublishedAsync(
			new MarkPublicationPublishedArgs(
				publication.GetRequiredId(),
				publication.TenantId,
				recordId,
				recordUrl,
				aggregatorPostId
			),
			cancellationToken
		);
		await this._StampAccountLastSuccessAsync(publication.SocialAccountId, cancellationToken);
		return JobOutcome.Succeeded;
	}

	/// <summary>
	/// A refused or blocked organisation connection: pause THIS publication with a
	/// Reconnect cause and leave the page Active. A refused key (401) also flags the
	/// connection the snapshot names, so Integrations says why and every retry stops
	/// before the write; the account is never flipped (spec failure table).
	/// </summary>
	private async Task _PauseForConnectionAsync(
		Publication publication,
		string rawCause,
		PublishResult.ConnectionFailure failure,
		CancellationToken cancellationToken,
		PublicationFailureDetail progress = default
	) {
		var cause = LastErrorSanitiser.Sanitize(rawCause) ?? rawCause;
		if (failure.InvalidateKey
			&& publication.AggregatorKind is { } kind
			&& publication.AggregatorConnectionId is { } connectionId) {
			await this._KeyStore.FlagInvalidAsync(
				kind, connectionId, failure.ProtectedKey, cause, cancellationToken
			);
		}

		await this._Transitions.MarkPausedAsync(
			new MarkPublicationPausedArgs(
				publication.GetRequiredId(),
				publication.TenantId,
				cause,
				PublicationFailureCategory.Reconnect,
				Detail: progress
			),
			cancellationToken
		);
	}

	private async Task _PauseForAccountAsync(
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
		await this._FlagAccountNeedsReconnectAsync(publication.SocialAccountId, cause, cancellationToken);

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

	private async Task<JobOutcome> _FailTransientAsync(
		Publication publication,
		string rawCause,
		JobContext context,
		CancellationToken cancellationToken,
		TimeSpan? retryAfter = null,
		PublicationFailureDetail progress = default
	) {
		var cause = LastErrorSanitiser.Sanitize(rawCause) ?? rawCause;
		if (context.Attempts + 1 >= context.MaxAttempts) {
			var parked = await this._FailOrParkAsync(
				new MarkPublicationFailedArgs(
					publication.GetRequiredId(),
					publication.TenantId,
					cause,
					PublicationFailureCategory.RetryLater,
					PublicationFailureReason.AttemptsExhausted,
					progress
				),
				cancellationToken
			);
			if (parked) {
				return JobOutcome.Succeeded;
			}

			return new JobOutcome.PermanentFailure(
				$"publishing gave up after {context.MaxAttempts} attempts: {cause}"
			);
		}

		return new JobOutcome.Retry(DelayOverride: retryAfter, Error: cause);
	}

	private async Task _StampAccountLastSuccessAsync(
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

	private async Task _FlagAccountNeedsReconnectAsync(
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

		await this._Db.SaveChangesAsync(cancellationToken);
	}
}
