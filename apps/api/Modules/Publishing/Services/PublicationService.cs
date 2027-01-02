using System.Globalization;
using System.Text;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Localization;
using PublyApp.Api.Modules.AuditLogs.Entities;
using PublyApp.Api.Modules.Posts.Audit;
using PublyApp.Api.Modules.Posts.Entities;
using PublyApp.Api.Modules.Publishing.Audit;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Lib;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Lib;
using PublyApp.Api.Modules.SocialAccounts.Services;

namespace PublyApp.Api.Modules.Publishing.Services;

/// <summary>
/// Arguments for scheduling a post onto one or more social accounts (D3 Task 1).
/// Each destination carries its own ISO 8601 UTC instant (the wire validator
/// guarantees the Z/offset designator); <see cref="TimeZone"/> is the IANA zone
/// every screen shows the schedule in.
/// </summary>
public record SchedulePublicationArgs(
	Guid TenantId,
	Guid PostId,
	IReadOnlyList<ScheduleDestination> Destinations,
	string TimeZone,
	Guid ActorUserId,
	// The operator switch (#2184): a destination whose provider is off is refused with ContentInvalid.
	Func<SocialProvider, bool>? IsProviderEnabled = null
);

/// <summary>
/// One destination of a schedule request (#2172): the account, its own instant (UTC) and
/// the content it overrides, if any. A destination without overrides inherits the post.
/// <see cref="HasOwnInstant"/> is true when the instant came from the destination itself
/// (not the shared default), so a refusal can be keyed on <c>destinations[i].scheduledAt</c>.
/// </summary>
public sealed record ScheduleDestination(
	Guid SocialAccountId,
	DateTime ScheduledAtUtc,
	RenditionOverrides? Overrides,
	bool HasOwnInstant = false
);

/// <summary>
/// Result union for scheduling. <see cref="ScheduleResult.NotFound"/> means the
/// post does not exist in the calling tenant (unknown id or foreign row — both 404).
/// </summary>
public abstract record ScheduleResult {
	public sealed record Scheduled(IReadOnlyList<Publication> Publications)
		: ScheduleResult;

	public sealed record NotFound() : ScheduleResult;

	/// <summary>
	/// An account is missing, inactive, or invisible in the post's project.
	/// <see cref="ErrorKey"/> discriminates the failure so the calling handler can
	/// pick the right translation key: the generic <c>accountIds</c> key for the
	/// dynamic-text causes, and <see cref="AccountNotInProjectErrorKey"/> for the
	/// static project-visibility cause.
	/// </summary>
	public sealed record InvalidAccounts(
		string Cause,
		string ErrorKey,
		TranslationKey? Key = null
	) : ScheduleResult {
		/// <summary>
		/// Stable key for the project-visibility failure, mapped by the handler to
		/// <c>ResponseKeys.PublicationScheduleAccountNotInProject</c> so the cause
		/// renders in the caller's locale (fr and en).
		/// </summary>
		public const string AccountNotInProjectErrorKey =
			"publication-schedule-account-not-in-project";
	}

	/// <summary>The schedule itself is invalid (past instant, bad zone).</summary>
	public sealed record InvalidSchedule(
		string Cause,
		string ErrorKey,
		TranslationKey? Key = null
	) : ScheduleResult;

	/// <summary>The post text is empty or over a target provider's limit (422).</summary>
	public sealed record ContentInvalid(PublishContentFailure Failure)
		: ScheduleResult;

	/// <summary>A destination's overrides are structurally unusable (422).</summary>
	public sealed record OverridesInvalid(RenditionOverrideFailure Failure)
		: ScheduleResult;

	/// <summary>Overrides would change segments a failed publication already sent (422).</summary>
	public sealed record SegmentsLocked() : ScheduleResult;
}

/// <summary>Outcome of cancelling a post's schedule (D3 Task 3).</summary>
public record CancelScheduleResult(int DeletedCount, int KeptCount);

/// <summary>
/// One wire row of the scheduled-publications list (D3 Task 4): the publication
/// plus its account/post context and the DST-aware zone-local ISO string.
/// </summary>
public sealed class ScheduledPublicationItem {
	public required Guid PublicationId { get; init; }
	public required Guid PostId { get; init; }
	public required string PostBodyPreview { get; init; }
	public required string PostStatus { get; init; }
	/// <summary>
	/// Destinations of the post that are published. Counted over the post's destinations:
	/// its live (not soft-deleted) publications, excluding Failed ones a newer publication
	/// of the same account replaced. The post status stays <c>failed</c> when one
	/// destination failed and another published; this count carries the detail.
	/// </summary>
	public required int PublishedCount { get; init; }
	/// <summary>
	/// Destinations of the post: its live (not soft-deleted) publications, excluding Failed
	/// ones a newer publication of the same account replaced. A re-issued pair counts once,
	/// as its newest row; if that newest row was cancelled (soft-deleted) the pair counts zero.
	/// </summary>
	public required int DestinationCount { get; init; }
	/// <summary>
	/// True when a newer publication (even a cancelled one) exists for the same post and
	/// account: this row is history and is not counted as a destination. Same rule as the
	/// publications list (<see cref="PublicationSupersession"/>); the row is still listed.
	/// </summary>
	public required bool Superseded { get; init; }
	// True when this destination overrides part of the post's content (#2172).
	public required bool Customized { get; init; }
	public required Guid SocialAccountId { get; init; }
	public required string AccountDisplayHandle { get; init; }
	/// <summary>Wire value of the account's network, e.g. <c>bluesky</c>.</summary>
	public required string AccountProvider { get; init; }
	public required DateTime ScheduledAtUtc { get; init; }
	public required string ScheduledAtLocal { get; init; }
	public required string TimeZone { get; init; }
	public required string Status { get; init; }
	/// <summary>
	/// Sanitised, ≤ 2 KB, provider-written failure cause for Failed/Paused rows; null when the
	/// provider gave none (the client then shows the category's translated message, #2653).
	/// Surfaces verbatim through the wire so the queue/calendar/history UI can
	/// show a plain-words reason plus a truthful next action (transparent
	/// failure cause). Null on every other status — the entity invariant
	/// clears the stored LastError on every non-failure transition. Already
	/// sanitised by LastErrorSanitiser before storage.
	/// </summary>
	public string? LastError { get; init; }
	/// <summary>Failure category wire value on Failed/Paused rows, else null (#2653).</summary>
	public string? FailureCategory { get; init; }
	/// <summary>Stable code for the sentence the failure carries (#2653), else null.</summary>
	public string? FailureReason { get; init; }
	/// <summary>Failing thread segment (1-based) for the failure sentence (#2653), else null.</summary>
	public int? FailureSegment { get; init; }
	/// <summary>Thread length for the failure sentence (#2653), else null.</summary>
	public int? FailureSegmentTotal { get; init; }
	/// <summary>Missing image (1-based) for the failure sentence (#2653), else null.</summary>
	public int? FailureImage { get; init; }
}

/// <summary>Arguments for the queue/calendar list (D3 Task 4).</summary>
public record FindScheduledPublicationsArgs(
	DateTime FromUtc,
	DateTime ToUtc,
	IReadOnlyList<PublicationStatus>? Statuses,
	string? Cursor,
	int Limit
);

/// <summary>Result union for the find endpoint.</summary>
public abstract record FindScheduledResult {
	public sealed record Success(
		CursorPaginatedResult<ScheduledPublicationItem> Page
	) : FindScheduledResult;

	public sealed record CursorNotFound() : FindScheduledResult;

	/// <summary>
	/// Window bounds violated: ErrorKey is publication-window-invalid or
	/// publication-window-too-wide, surfaced as a stable 422 key.
	/// </summary>
	public sealed record InvalidWindow(string ErrorKey) : FindScheduledResult;
}

/// <summary>
/// Arguments for editing a post's text and/or replacing its schedule pair (D3
/// Task 2). Instant and zone travel together or not at all.
/// </summary>
public record EditPostScheduleArgs(
	Guid TenantId,
	Guid PostId,
	PatchField<string> Body,
	PatchField<DateTime> ScheduledAtLocal,
	PatchField<string> TimeZone,
	Guid ActorUserId
);

/// <summary>
/// Arguments for cancelling every scheduled publication of one post (D3 Task 4).
/// Tenant-scoped load; actor recorded for audit parity with the other writers.
/// </summary>
public record CancelPostScheduleArgs(
	Guid TenantId,
	Guid PostId,
	Guid ActorUserId
);

/// <summary>
/// One reschedule the CALLING HANDLER still owes a publication: apply it through
/// <see cref="IPublicationStatusTransitionService"/>, the single legal writer of
/// <see cref="PublicationStatus"/>. Carries the validated schedule pair so the
/// handler never re-parses or re-validates the wire values.
/// </summary>
public sealed record PendingReschedule(
	Guid PublicationId,
	Guid SocialAccountId,
	PublicationSchedule Schedule
);

/// <summary>
/// Result union for the edit endpoint. <see cref="EditPostScheduleResult.InProgressConflict"/>
/// refuses the WHOLE edit while any publication is being published right now.
/// </summary>
public abstract record EditPostScheduleResult {
	public sealed record Success(
		Post Post,
		IReadOnlyList<PendingReschedule> Reschedules
	) : EditPostScheduleResult;

	public sealed record NotFound() : EditPostScheduleResult;

	/// <summary>Any publication is InProgress — the whole edit is refused (409).</summary>
	public sealed record InProgressConflict() : EditPostScheduleResult;

	/// <summary>The new schedule is invalid (past instant beyond drift, bad zone).</summary>
	public sealed record InvalidSchedule(
		string Cause,
		string ErrorKey,
		TranslationKey? Key = null
	) : EditPostScheduleResult;

	/// <summary>The effective post text is empty or over a target provider's limit (422).</summary>
	public sealed record ContentInvalid(PublishContentFailure Failure)
		: EditPostScheduleResult;

	/// <summary>The edit would change an already-published thread segment (422).</summary>
	public sealed record SegmentsLocked() : EditPostScheduleResult;
}

public interface IPublicationService {
	Task<ScheduleResult> ScheduleAsync(
		SchedulePublicationArgs args,
		CancellationToken cancellationToken = default
	);

	/// <summary>
	/// Hard-deletes every Scheduled publication of the post and returns the
	/// deleted/kept counts, or null when the post does not exist in the tenant.
	/// </summary>
	Task<CancelScheduleResult?> CancelScheduleAsync(
		CancelPostScheduleArgs args,
		CancellationToken cancellationToken = default
	);

	Task<FindScheduledResult> FindScheduledAsync(
		FindScheduledPublicationsArgs args,
		CancellationToken cancellationToken = default
	);

	/// <summary>
	/// The post's live publications in every status that a newer one did not replace,
	/// oldest schedule first, capped, with the same fields as the queue rows. Null when the
	/// post does not exist in the tenant.
	/// </summary>
	Task<IReadOnlyList<ScheduledPublicationItem>?> FindForPostAsync(
		Guid postId,
		CancellationToken cancellationToken = default
	);

	/// <summary>
	/// Validates and stages a post's text/schedule edit, returning the result
	/// union for the calling handler to apply. Lives on the interface (not just the
	/// concrete service) so handlers depend on <see cref="IPublicationService"/>
	/// and resolve through the [Service] registration.
	/// </summary>
	Task<EditPostScheduleResult> EditPostCoreAsync(
		EditPostScheduleArgs args,
		CancellationToken cancellationToken = default
	);
}

[PublyApp.Api.Lib.DI.Service(Microsoft.Extensions.DependencyInjection.ServiceLifetime.Scoped)]
public sealed class PublicationService : IPublicationService {
	// Small tolerance so an operator clicking "schedule for 10:00" at 09:59:58 is
	// not rejected by clock drift between browser and server.
	private const int _PastDriftToleranceSeconds = 120;

	private readonly AppDbContext _DbContext;
	private readonly IHttpContextAccessor _HttpContextAccessor;

	public PublicationService(
		AppDbContext dbContext,
		IHttpContextAccessor httpContextAccessor
	) {
		this._DbContext = dbContext;
		this._HttpContextAccessor = httpContextAccessor;
	}

	public async Task<ScheduleResult> ScheduleAsync(
		SchedulePublicationArgs args,
		CancellationToken cancellationToken = default
	) {
		var invalidSchedule = PublicationService._ValidateScheduleInput(args);
		if (invalidSchedule is not null) {
			return invalidSchedule;
		}

		var timeZoneId = args.TimeZone.Trim();
		var post = await this._LoadPostAsync(args.PostId, cancellationToken);
		if (post is null) {
			return new ScheduleResult.NotFound();
		}

		var accountIds = args.Destinations
			.Select(destination => destination.SocialAccountId)
			.ToList();
		if (accountIds.Distinct().Count() != accountIds.Count) {
			return new ScheduleResult.InvalidAccounts(
				"An account can be listed only once per request.",
				"accountIds"
			);
		}

		var accounts = await (
			from account in this._DbContext.SocialAccount
			where !account.IsDeleted
				&& account.Id != null
				&& accountIds.Contains(account.Id.Value)
			select account
		).ToListAsync(cancellationToken);

		await SocialAccountProjectLinkLoader.LoadAsync(
			this._DbContext, accounts, cancellationToken
		);

		foreach (var accountId in accountIds) {
			var failure = PublicationService._ValidateAccount(accounts, accountId, post);
			if (failure is not null) {
				return failure;
			}
		}

		// Each destination's EFFECTIVE content (post + sent or inherited overrides) is
		// validated once, in StageRenditionsAsync, so a failure names the destination (and
		// the segment of a thread) for the content that will really be published.
		var source = await RenditionResolver.LoadSourceAsync(
			this._DbContext, post, cancellationToken
		);

		// The parsed value is already the exact UTC instant (validator contract):
		// no conversion here. Rows default to Scheduled on insert — no transition.
		// The row id is minted up front so the deterministic key and the rendition's
		// foreign key are known before the single SaveChanges (Epic A §4.1).
		var publications = args.Destinations
			.Select(destination => {
				var publicationId = Guid.CreateVersion7();
				return new Publication {
					Id = publicationId,
					TenantId = args.TenantId,
					PostId = post.GetRequiredId(),
					SocialAccountId = destination.SocialAccountId,
					Status = PublicationStatus.Scheduled,
					ScheduledAtUtc = destination.ScheduledAtUtc,
					ScheduledTimeZone = timeZoneId,
					IdempotencyKey = PublicationIdempotencyKey.For(publicationId),
				};
			})
			.ToList();

		// One transaction: the carried source rows stay locked until the new rows commit.
		await using var transaction =
			await this._DbContext.Database.BeginTransactionAsync(cancellationToken);
		this._DbContext.Publication.AddRange(publications);

		// Re-issuing a failed thread continues after its last published segment.
		var carried = await ThreadSegments.CarryOverFailedProgressAsync(
			this._DbContext,
			args.TenantId,
			post.GetRequiredId(),
			publications
				.Select(publication => (publication.GetRequiredId(), publication.SocialAccountId))
				.ToList(),
			cancellationToken
		);

		var staged = await RenditionResolver.StageRenditionsAsync(
			this._DbContext,
			args.TenantId,
			source,
			publications
				.Zip(args.Destinations, (publication, destination) => (
					publication.GetRequiredId(),
					destination.Overrides,
					accounts.Single(candidate => candidate.GetRequiredId() == destination.SocialAccountId)
				))
				.ToList(),
			carried,
			cancellationToken,
			args.IsProviderEnabled
		);
		if (staged is not StageRenditionsResult.Staged) {
			// Nothing is saved, but the new publications and segment copies are still
			// tracked: drop them so nothing later in the request can persist them.
			this._DbContext.ChangeTracker.Clear();
			return PublicationService._ToScheduleFailure(staged);
		}

		this._AddAuditEntry(args);
		await this._DbContext.SaveChangesAsync(cancellationToken);
		await transaction.CommitAsync(cancellationToken);

		return new ScheduleResult.Scheduled(publications);
	}

	// Only safe to read the tail row when a next page exists (an empty window used to 500 on an
	// unconditional rows[^1], round-2 finding): callers guard on hasNextPage.
	private static string _EncodeCursor(Publication last) {
		return PublicationService._EncodeCursor(last.ScheduledAtUtc, last.GetRequiredId());
	}

	private static bool _AllowsCarryover(IReadOnlyList<PublicationStatus>? statuses) {
		return statuses is { Count: > 0 }
			&& (statuses.Contains(PublicationStatus.InProgress)
				|| statuses.Contains(PublicationStatus.Paused));
	}

	private static FindScheduledResult.InvalidWindow? _ValidateWindow(FindScheduledPublicationsArgs args) {
		if (args.FromUtc > args.ToUtc) {
			return new FindScheduledResult.InvalidWindow("publication-window-invalid");
		}

		return args.ToUtc - args.FromUtc > TimeSpan.FromDays(32)
			? new FindScheduledResult.InvalidWindow("publication-window-too-wide")
			: null;
	}

	private async Task<bool> _CursorAnchorExistsAsync(
		FindScheduledPublicationsArgs args,
		Guid cursorId,
		DateTime cursorInstant,
		bool carryoverAllowed,
		CancellationToken cancellationToken
	) {
		return await (
			from p in this._DbContext.Publication.AsNoTracking()
			where p.Id == cursorId
				&& !p.IsDeleted
				&& p.ScheduledAtUtc == cursorInstant
				&& p.ScheduledAtUtc <= args.ToUtc
				&& (p.ScheduledAtUtc >= args.FromUtc
					|| carryoverAllowed)
			select p.Id
		).AnyAsync(cancellationToken);
	}

	private static ScheduleResult.InvalidSchedule? _ValidateScheduleInput(SchedulePublicationArgs args) {
		var timeZoneId = args.TimeZone.Trim();
		if (!TimeZoneInfo.TryFindSystemTimeZoneById(timeZoneId, out var zone)
			|| zone is null) {
			return new ScheduleResult.InvalidSchedule(
				$"'{timeZoneId}' is not an IANA time zone identifier.",
				"timeZone"
			);
		}

		var earliestAllowed = DateTime.UtcNow.AddSeconds(-PublicationService._PastDriftToleranceSeconds);
		for (var index = 0; index < args.Destinations.Count; index++) {
			var destination = args.Destinations[index];
			if (destination.ScheduledAtUtc < earliestAllowed) {
				// A destination's own instant is keyed on that destination; the shared
				// default (and the accountIds shape) stays on scheduledAtLocal.
				return new ScheduleResult.InvalidSchedule(
					"The requested date is already in the past. Pick a future date and time.",
					destination.HasOwnInstant
						? $"destinations[{index}].scheduledAt"
						: "scheduledAtLocal",
					ResponseKeys.ScheduleDateInPast
				);
			}
		}

		return null;
	}

	private static ScheduleResult _ToScheduleFailure(StageRenditionsResult staged) {
		return staged switch {
			StageRenditionsResult.OverridesInvalid overridesInvalid =>
				new ScheduleResult.OverridesInvalid(overridesInvalid.Failure),
			StageRenditionsResult.ContentInvalid contentInvalid =>
				new ScheduleResult.ContentInvalid(contentInvalid.Failure),
			_ => new ScheduleResult.SegmentsLocked(),
		};
	}

	/// <summary>
	/// Validates the whole edit and stages every change EXCEPT publication status:
	/// the post text is set on the tracked post, and each Scheduled/Paused target
	/// becomes a <see cref="PendingReschedule"/> for the calling handler to apply
	/// through <see cref="IPublicationStatusTransitionService"/> (handlers
	/// orchestrate; domain services never inject domain services). Deliberately not
	/// on <see cref="IPublicationService"/>: the use case spans this preparation
	/// plus handler-driven transitions.
	/// </summary>
	public async Task<EditPostScheduleResult> EditPostCoreAsync(
		EditPostScheduleArgs args,
		CancellationToken cancellationToken = default
	) {
		var post = await this._LoadPostAsync(args.PostId, cancellationToken);
		if (post is null) {
			return new EditPostScheduleResult.NotFound();
		}

		// Refuse BEFORE touching anything: the text stays untouched too.
		var postId = post.GetRequiredId();
		var hasInProgress = await (
			from p in this._DbContext.Publication.AsNoTracking()
			where p.PostId == postId
				&& !p.IsDeleted
				&& p.Status == PublicationStatus.InProgress
			select p.Id
		).AnyAsync(cancellationToken);
		if (hasInProgress) {
			return new EditPostScheduleResult.InProgressConflict();
		}

		// Build the schedule value object ONCE, before any write (plan Step 3).
		var (schedule, scheduleFailure) = PublicationService._ParseEditSchedule(args);
		if (scheduleFailure is not null) {
			return scheduleFailure;
		}

		var targets = await (
			from p in this._DbContext.Publication
			where p.PostId == postId
				&& !p.IsDeleted
				&& (p.Status == PublicationStatus.Scheduled
					|| p.Status == PublicationStatus.Paused)
			orderby p.Id
			select p
		).ToListAsync(cancellationToken);

		// Validate each target's EFFECTIVE content (the edited shared text overlaid with
		// that destination's overrides) BEFORE touching the tracked post (issue #2169):
		// an over-limit edit must not be saved onto a scheduled post.
		var source = await RenditionResolver.LoadSourceAsync(
			this._DbContext, post, cancellationToken
		);
		var contentFailure = await this._FindEditContentFailureAsync(args, source, targets, cancellationToken);
		if (contentFailure is not null) {
			return new EditPostScheduleResult.ContentInvalid(contentFailure);
		}

		// A thread whose first segment is already published keeps its text (#2171).
		if (args.Body.IsPresent && args.Body.Value is not null
			&& args.Body.Value != post.Body
			&& source.FollowUps.Count > 0
			&& await ThreadSegments.PublishedSegmentCountAsync(
				this._DbContext, postId, cancellationToken
			) > 0) {
			return new EditPostScheduleResult.SegmentsLocked();
		}

		if (args.Body.IsPresent && args.Body.Value is not null) {
			post.Body = args.Body.Value;
		}

		// Rows are NOT written here. Each Scheduled/Paused target becomes a plan the
		// calling handler applies through IPublicationStatusTransitionService; id
		// order keeps the handler's application deterministic.
		var reschedules = new List<PendingReschedule>();
		if (schedule is not null) {
			// A row parked « to be checked » may already have reached the provider: moving it would
			// erase the mark and its error, which warn the person and allow « Mark as published ».
			// (The open attempt row is what stops a second send; the mark is not that guard.)
			reschedules.AddRange(targets
				.Where(publication =>
					publication.FailureCategory != PublicationFailureCategory.NeedsReview)
				.Select(publication =>
				new PendingReschedule(
					publication.GetRequiredId(),
					publication.SocialAccountId,
					schedule
				)
			));
		}

		this._AddAuditEntry(
			args.ActorUserId,
			PostAuditActions.Post.Updated,
			postId,
			new {
				args.TenantId,
				PostId = postId,
				RescheduledCount = reschedules.Count,
			}
		);
		// Same-SaveChanges as the body write, so the text change and its audit
		// commit atomically. The publication.rescheduled summary is written by the
		// calling handler AFTER the transitions, so it counts APPLIED moves.
		await this._DbContext.SaveChangesAsync(cancellationToken);

		return new EditPostScheduleResult.Success(post, reschedules);
	}

	private static (PublicationSchedule? Schedule, EditPostScheduleResult.InvalidSchedule? Failure) _ParseEditSchedule(
		EditPostScheduleArgs args
	) {
		if (!args.ScheduledAtLocal.IsPresent) {
			return args.TimeZone.IsPresent
				? (null, new EditPostScheduleResult.InvalidSchedule(
					"timeZone can only be changed together with scheduledAtLocal.",
					"timeZone"
				))
				: (null, null);
		}

		if (!args.TimeZone.IsPresent) {
			return (null, new EditPostScheduleResult.InvalidSchedule(
				"scheduledAtLocal and timeZone must be sent together.",
				"scheduledAtLocal"
			));
		}

		var timeZoneRaw = args.TimeZone.Value;
		if (timeZoneRaw is null) {
			return (null, new EditPostScheduleResult.InvalidSchedule(
				"'null' is not an IANA time zone identifier.",
				"timeZone"
			));
		}

		var timeZoneValue = timeZoneRaw.Trim();
		if (!TimeZoneInfo.TryFindSystemTimeZoneById(timeZoneValue, out _)) {
			return (null, new EditPostScheduleResult.InvalidSchedule(
				$"'{timeZoneValue}' is not an IANA time zone identifier.",
				"timeZone"
			));
		}

		// Past-drift rule on the raw pair, same tolerance as scheduling.
		if (args.ScheduledAtLocal.Value
			< DateTime.UtcNow.AddSeconds(-PublicationService._PastDriftToleranceSeconds)) {
			return (null, new EditPostScheduleResult.InvalidSchedule(
				"The requested date is already in the past. "
					+ "Pick a future date and time.",
				"scheduledAtLocal",
				ResponseKeys.ScheduleDateInPast
			));
		}

		try {
			return (PublicationSchedule.Create(args.ScheduledAtLocal.Value, timeZoneValue), null);
		} catch (ArgumentException ex) {
			// Plain-words cause surfaced verbatim (transparent failure causes).
			return (null, new EditPostScheduleResult.InvalidSchedule(ex.Message, "timeZone"));
		}
	}

	/// <summary>The first target whose effective content (edited text + its overrides) no longer fits its provider.</summary>
	private async Task<PublishContentFailure?> _FindEditContentFailureAsync(
		EditPostScheduleArgs args,
		SourceContent source,
		List<Publication> targets,
		CancellationToken cancellationToken
	) {
		var editedSource = args.Body.IsPresent && args.Body.Value is not null
			? source with { Body = args.Body.Value }
			: source;
		var targetIds = targets.Select(target => target.GetRequiredId()).ToList();
		var renditions = await RenditionResolver.LoadOverridesAsync(
			this._DbContext, targetIds, cancellationToken
		);
		var targetAccountIds = targets
			.Select(target => target.SocialAccountId)
			.Distinct()
			.ToList();
		var targetAccounts = await (
			from account in this._DbContext.SocialAccount.AsNoTracking()
			where account.Id != null
				&& targetAccountIds.Contains(account.Id.Value)
			select account
		).ToListAsync(cancellationToken);
		foreach (var target in targets) {
			var account = targetAccounts.FirstOrDefault(
				candidate => candidate.GetRequiredId() == target.SocialAccountId
			);
			if (account is null) {
				continue;
			}

			var contentFailure = PublishValidationService.ValidateDestination(
				RenditionResolver.Resolve(
					editedSource,
					renditions.TryGetValue(target.GetRequiredId(), out var overrides) ? overrides : null
				),
				account
			);
			if (contentFailure is not null) {
				return contentFailure;
			}
		}

		return null;
	}

	private static ScheduleResult.InvalidAccounts? _ValidateAccount(
		List<SocialAccount> accounts,
		Guid accountId,
		Modules.Posts.Entities.Post post
	) {
		var account = accounts.FirstOrDefault(
			a => a.GetRequiredId() == accountId
		);
		if (account is null) {
			return new ScheduleResult.InvalidAccounts(
				$"Social account {accountId} was not found in this tenant.",
				"accountIds",
				ResponseKeys.ScheduleAccountNotFound
			);
		}

		if (account.Status != SocialAccountStatus.Active) {
			return new ScheduleResult.InvalidAccounts(
				$"Social account {account.DisplayHandle} is not active. "
				+ "Reconnect it before scheduling.",
				"accountIds",
				ResponseKeys.ScheduleAccountNotActive
			);
		}

		// A post bound to a project accepts only accounts visible in THAT project;
		// a project-less post is tenant-wide and accepts every active account. The
		// cause is plain words (transparent-failure rule); the stable key drives
		// the localized response-message translation.
		if (post.ProjectId is Guid projectId
			&& !VisibleIn.Visible(account, projectId)) {
			return new ScheduleResult.InvalidAccounts(
				"This account is not attached to the post's project. Pick an "
					+ "account visible in the project, or remove the post's project.",
				ScheduleResult.InvalidAccounts.AccountNotInProjectErrorKey
			);
		}

		return null;
	}

	private void _AddAuditEntry(SchedulePublicationArgs args) {
		this._AddAuditEntry(
			args.ActorUserId,
			PublishingAuditActions.Publication.Scheduled,
			args.PostId,
			new {
				args.TenantId,
				args.PostId,
				Count = args.Destinations.Count,
				ScheduledAtUtc = args.Destinations.Min(destination => destination.ScheduledAtUtc).ToString("o"),
				ScheduledTimeZone = args.TimeZone.Trim(),
				Destinations = args.Destinations.Select(destination => new {
					destination.SocialAccountId,
					ScheduledAtUtc = destination.ScheduledAtUtc.ToString("o"),
					Customized = destination.Overrides is { IsEmpty: false },
				}),
			}
		);
	}

	/// <summary>
	/// Adds the audit entry to the current change tracker so it is flushed by the
	/// same SaveChanges — and therefore the same transaction — as the state change
	/// it records. Deliberately not IAuditLogService: that would be a
	/// service-to-service dependency, and its own SaveChanges would make the audit
	/// a second commit that a cancellation could skip.
	/// </summary>
	public async Task<CancelScheduleResult?> CancelScheduleAsync(
		CancelPostScheduleArgs args,
		CancellationToken cancellationToken = default
	) {
		var tenantId = args.TenantId;
		var postId = args.PostId;
		var actorUserId = args.ActorUserId;
		var postExists = await (
			from p in this._DbContext.Post.AsNoTracking()
			where p.Id == postId
				&& !p.IsDeleted
			select p.Id
		).AnyAsync(cancellationToken);
		if (!postExists) {
			return null;
		}

		// A publication that already published thread segments, or that replaced a failed
		// one, is soft-deleted, not removed: its results must outlive the cancel so the segments stay locked
		// and a later publish continues after them instead of posting them twice
		// (#2171). Everything else is a SQL DELETE, not a status transition:
		// cancelled publications leave no history row (the audit entry below carries
		// the durable record).
		var now = DateTime.UtcNow;
		// #2886: a row whose write may have landed is never deleted (the handler parks it first), or a
		// new publish of the same post would send it again with no predecessor to look up.
		var withProgressCount = await (
			from p in this._DbContext.Publication
			where p.PostId == postId
				&& !p.IsDeleted
				&& p.Status == PublicationStatus.Scheduled
				&& !this._DbContext.PublishAttempt.Any(attempt =>
					attempt.PublicationId == p.Id
						&& !attempt.IsDeleted
						&& (attempt.SubmissionState == SubmissionState.NotSent
							|| attempt.SubmissionState == SubmissionState.Unknown))
				&& (this._DbContext.PublicationSegmentResult.Any(result =>
					result.PublicationId == p.Id && !result.IsDeleted)
					// A row that replaces a failure is soft-deleted too: a soft-deleted newer row still
					// supersedes the older failure (PostStatusDerivation), so the failure does not
					// come back and the post really returns to Draft.
					|| this._DbContext.Publication.Any(older =>
						older.PostId == p.PostId
							&& older.SocialAccountId == p.SocialAccountId
							&& older.Id != p.Id
							&& older.CreatedAt < p.CreatedAt
							&& older.Status == PublicationStatus.Failed
							&& !older.IsDeleted))
			select p
		).ExecuteUpdateAsync(
			setters => setters
				.SetProperty(p => p.IsDeleted, true)
				.SetProperty(p => p.DeletedAt, now)
				.SetProperty(p => p.UpdatedAt, now),
			cancellationToken
		);
		var deletedCount = withProgressCount + await (
			from p in this._DbContext.Publication
			where p.PostId == postId
				&& !p.IsDeleted
				&& p.Status == PublicationStatus.Scheduled
				&& !this._DbContext.PublishAttempt.Any(attempt =>
					attempt.PublicationId == p.Id
						&& !attempt.IsDeleted
						&& (attempt.SubmissionState == SubmissionState.NotSent
							|| attempt.SubmissionState == SubmissionState.Unknown))
			select p
		).ExecuteDeleteAsync(cancellationToken);

		var keptCount = await (
			from p in this._DbContext.Publication.AsNoTracking()
			where p.PostId == postId
				&& !p.IsDeleted
			select p.Id
		).CountAsync(cancellationToken);

		if (deletedCount > 0) {
			this._AddAuditEntry(
				actorUserId,
				PublishingAuditActions.Publication.Schedule.Cancelled,
				postId,
				new {
					TenantId = tenantId,
					PostId = postId,
					DeletedCount = deletedCount,
					KeptCount = keptCount,
				}
			);
			await this._DbContext.SaveChangesAsync(cancellationToken);
		}

		return new CancelScheduleResult(deletedCount, keptCount);
	}

	private const int _BodyPreviewMaxLength = 120;

	public async Task<FindScheduledResult> FindScheduledAsync(
		FindScheduledPublicationsArgs args,
		CancellationToken cancellationToken = default
	) {
		this._DbContext.RequireTenantScope();
		var invalidWindow = PublicationService._ValidateWindow(args);
		if (invalidWindow is not null) {
			return invalidWindow;
		}

		// Carryover is opt-in: InProgress/Paused rows that sit before FromUtc
		// stay visible only when the caller explicitly asked for them via
		// `Statuses`. The queue (scheduled,in_progress,paused) opts in so the
		// worker-not-done / reconnect-pending rows keep their place in the
		// queue; the calendar (no filter) stays strictly bounded.
		var carryoverAllowed = PublicationService._AllowsCarryover(args.Statuses);

		var baseQuery =
			from publication in this._DbContext.Publication.AsNoTracking()
			where !publication.IsDeleted
				&& publication.ScheduledAtUtc <= args.ToUtc
				&& (publication.ScheduledAtUtc >= args.FromUtc
					|| (carryoverAllowed
						&& (publication.Status == PublicationStatus.InProgress
							|| publication.Status == PublicationStatus.Paused)))
				&& (args.Statuses == null
					|| args.Statuses.Count == 0
					|| args.Statuses.Contains(publication.Status))
			select new {
				Publication = publication,
				AccountHandle = this._DbContext.SocialAccount
					.Where(a => a.Id == publication.SocialAccountId)
					.Select(a => a.DisplayHandle)
					.FirstOrDefault(),
				AccountProvider = this._DbContext.SocialAccount
					.Where(a => a.Id == publication.SocialAccountId)
					.Select(a => a.Provider)
					.FirstOrDefault(),
			};

		if (!string.IsNullOrEmpty(args.Cursor)) {
			if (!PublicationService._TryDecodeCursor(args.Cursor, out var cursorInstant,
					out var cursorId)) {
				return new FindScheduledResult.CursorNotFound();
			}

			// Cursor eligibility binds the supplied timestamp to the STORED row
			// (forged timestamp guard, kept) and mirrors the FromUtc gate. The
			// mutable `Statuses` filter is NOT re-applied to the anchor: a row
			// that legitimately transitioned between pages (Scheduled →
			// Published by the worker, Scheduled → Failed, etc.) must remain a
			// usable cursor — the keyset filter that follows only relies on
			// (ScheduledAtUtc, Id), and the anchor's current status has no
			// bearing on which rows come after it in the keyset walk. When the
			// caller opted into carryover (InProgress/Paused in `Statuses`),
			// the FromUtc gate on the anchor itself is also waived: the caller
			// already accepted that pre-FromUtc rows participate, so re-applying
			// the window here would re-break the cursor as soon as the worker
			// mutates the anchor's status out of InProgress/Paused.
			var cursorExists = await this._CursorAnchorExistsAsync(
				args, cursorId, cursorInstant, carryoverAllowed, cancellationToken
			);
			if (!cursorExists) {
				return new FindScheduledResult.CursorNotFound();
			}

			baseQuery = baseQuery.Where(row =>
				row.Publication.ScheduledAtUtc > cursorInstant
				|| (row.Publication.ScheduledAtUtc == cursorInstant
					&& row.Publication.Id > cursorId)
			);
		}

		var rows = await baseQuery
			.OrderBy(row => row.Publication.ScheduledAtUtc)
			.ThenBy(row => row.Publication.Id)
			.Take(args.Limit + 1)
			.ToListAsync(cancellationToken);

		var hasNextPage = rows.Count > args.Limit;
		var pageRows = rows.Take(args.Limit).ToList();

		var items = await this._ToItemsAsync(
			pageRows.Select(row => (row.Publication, row.AccountHandle, row.AccountProvider)).ToList(),
			cancellationToken
		);

		var page = new CursorPaginatedResult<ScheduledPublicationItem> {
			Data = items,
			NextCursor = hasNextPage ? PublicationService._EncodeCursor(pageRows[^1].Publication) : null,
		};
		return new FindScheduledResult.Success(page);
	}

	/// <summary>
	/// Wire rows for the given publications, with the post-level counts and flags every
	/// list surface shares (queue, calendar, a post's own list).
	/// </summary>
	private async Task<List<ScheduledPublicationItem>> _ToItemsAsync(
		List<(Publication Publication, string AccountHandle, SocialProvider AccountProvider)> rows,
		CancellationToken cancellationToken,
		bool knownNotSuperseded = false
	) {
		var postIds = rows
			.Select(row => row.Publication.PostId)
			.Distinct()
			.ToList();

		var postRows = await (
			from p in this._DbContext.Post.AsNoTracking()
			where p.Id.HasValue && postIds.Contains(p.Id.Value)
			select new { PostIdValue = p.Id, p.Body }
		).ToListAsync(cancellationToken);

		var postInfos = new Dictionary<Guid, string>(postRows.Count);
		foreach (var row in postRows) {
			if (row.PostIdValue is { } postIdValue) {
				postInfos[postIdValue] = row.Body;
			}
		}

		// The preview shows what each destination will publish (post + rendition).
		var pagePublicationIds = rows.Select(row => row.Publication.GetRequiredId()).ToList();
		var renditionTexts = await this._DbContext.Rendition
			.AsNoTracking()
			.Where(rendition => pagePublicationIds.Contains(rendition.PublicationId))
			.ToDictionaryAsync(
				rendition => rendition.PublicationId,
				rendition => rendition.TextOverrides,
				cancellationToken
			);

		// SQL aggregates (soft-deleted newer rows still supersede, as PublicationSupersession).
		var summaries = await PostStatusSummaryQuery.SummarizeAsync(
			this._DbContext, postIds, cancellationToken
		);
		// The post's own list already left replaced rows out: nothing to look up.
		var supersededIds = knownNotSuperseded
			? []
			: await PostStatusSummaryQuery.SupersededIdsAsync(
				this._DbContext, pagePublicationIds, cancellationToken
			);

		var items = new List<ScheduledPublicationItem>(rows.Count);
		foreach (var (publication, accountHandle, accountProvider) in rows) {
			var postId = publication.PostId;
			var sourceBody = postInfos.TryGetValue(postId, out var value)
				? value ?? string.Empty
				: string.Empty;
			var hasRendition = renditionTexts.TryGetValue(publication.GetRequiredId(), out var textsJson);
			var body = RenditionResolver.EffectiveRootText(sourceBody, textsJson);
			var summary = summaries.GetValueOrDefault(postId, PostStatusSummaryQuery.Empty);

			var failure = PublicationFailureCategoryWire.ResolveForStatus(
				publication.Status, publication.LastError, publication.FailureReason, publication.FailureDetail()
			);
			items.Add(new ScheduledPublicationItem {
				PublicationId = publication.GetRequiredId(),
				PostId = postId,
				PostBodyPreview = body.Length <= PublicationService._BodyPreviewMaxLength
					? body
					: body[..PublicationService._BodyPreviewMaxLength],
				PostStatus = PostStatusDerivation.FormatPostStatus(summary.Status),
				PublishedCount = summary.PublishedCount,
				DestinationCount = summary.DestinationCount,
				Superseded = supersededIds.Contains(publication.GetRequiredId()),
				Customized = hasRendition,
				SocialAccountId = publication.SocialAccountId,
				AccountDisplayHandle = accountHandle ?? string.Empty,
				AccountProvider = SocialAccountWire.FormatProvider(accountProvider),
				ScheduledAtUtc = publication.ScheduledAtUtc,
				ScheduledAtLocal = PublicationZoneFormatter.ToLocalIso(
					publication.ScheduledAtUtc,
					publication.ScheduledTimeZone
				),
				TimeZone = publication.ScheduledTimeZone,
				Status = PublicationWire.FormatStatus(publication.Status),
				// LastError is sanitised on write by PublicationStatusTransitionService
				// through LastErrorSanitiser.Sanitize (transparent-failure rule). Keep
				// stale data off the wire even if an old row predates the transition
				// service's clear-on-resume invariant.
				LastError = failure.Cause,
				FailureReason = PublicationFailureCategoryWire.FormatReason(failure.Reason),
				FailureSegment = failure.Detail.Segment,
				FailureSegmentTotal = failure.Detail.SegmentTotal,
				FailureImage = failure.Detail.Image,
				FailureCategory = PublicationFailureCategoryWire.FormatForStatus(
					publication.Status, publication.FailureCategory, failure.Reason
				),
			});
		}

		return items;
	}

	/// <summary>Most rows the post's own list returns; a post's live destinations stay far below it.</summary>
	private const int _PostListCap = 100;

	public async Task<IReadOnlyList<ScheduledPublicationItem>?> FindForPostAsync(
		Guid postId,
		CancellationToken cancellationToken = default
	) {
		this._DbContext.RequireTenantScope();
		if (await this._LoadPostAsync(postId, cancellationToken) is null) {
			return null;
		}

		// Live, non-replaced rows only (a cancelled or replaced publication is history),
		// every status, no window: a failed or far-out row is what the edit page needs.
		var rows = await (
			from publication in this._DbContext.Publication.AsNoTracking()
				.Where(PublicationSupersession.IsNotSupersededIn(this._DbContext.Publication))
			where publication.PostId == postId
				&& !publication.IsDeleted
			orderby publication.ScheduledAtUtc, publication.Id
			select new {
				Publication = publication,
				AccountHandle = this._DbContext.SocialAccount
					.Where(a => a.Id == publication.SocialAccountId)
					.Select(a => a.DisplayHandle)
					.FirstOrDefault(),
				AccountProvider = this._DbContext.SocialAccount
					.Where(a => a.Id == publication.SocialAccountId)
					.Select(a => a.Provider)
					.FirstOrDefault(),
			}
		).Take(PublicationService._PostListCap).ToListAsync(cancellationToken);

		return await this._ToItemsAsync(
			rows.Select(row => (row.Publication, row.AccountHandle, row.AccountProvider)).ToList(),
			cancellationToken,
			knownNotSuperseded: true
		);
	}

	private async Task<Post?> _LoadPostAsync(
		Guid postId,
		CancellationToken cancellationToken
	) {
		return await (
			from p in this._DbContext.Post
			where p.Id == postId
				&& !p.IsDeleted
			select p
		).FirstOrDefaultAsync(cancellationToken);
	}

	private static string _EncodeCursor(DateTime utcInstant, Guid id) {
		return Convert.ToBase64String(Encoding.UTF8.GetBytes(
			$"{utcInstant:O}|{id}"
		));
	}

	private static bool _TryDecodeCursor(
		string? encoded,
		out DateTime utcInstant,
		out Guid id
	) {
		utcInstant = default;
		id = default;
		if (string.IsNullOrEmpty(encoded)) {
			return false;
		}

		string decoded;
		try {
			decoded = Encoding.UTF8.GetString(
				Convert.FromBase64String(encoded)
			);
		} catch (FormatException) {
			return false;
		}

		var separatorIndex = decoded.IndexOf('|');
		if (separatorIndex < 0) {
			return false;
		}

		if (!DateTime.TryParse(decoded[..separatorIndex],
				CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal,
				out var parsed)) {
			return false;
		}

		if (!Guid.TryParse(decoded[(separatorIndex + 1)..], out var parsedId)) {
			return false;
		}

		utcInstant = parsed.ToUniversalTime();
		id = parsedId;
		return true;
	}

	private void _AddAuditEntry(
		Guid userId,
		string action,
		Guid? targetId,
		object details
	) {
		var httpContext = this._HttpContextAccessor.HttpContext;

		var auditLog = AuditLog.CreateEntry(
			userId: userId,
			action: action,
			targetId: targetId,
			details: details,
			ipAddress: httpContext?.Connection.RemoteIpAddress?.ToString(),
			userAgent: httpContext?.Request.Headers.UserAgent.ToString()
		);

		_ = this._DbContext.AuditLog.Add(auditLog);
	}
}
