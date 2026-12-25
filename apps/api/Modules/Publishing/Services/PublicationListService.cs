using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Modules.Publishing.Entities;
using PublyApp.Api.Modules.Publishing.Lib;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Services;

namespace PublyApp.Api.Modules.Publishing.Services;

public sealed record FindPublicationsArgs(
	Guid TenantId,
	string? Cursor,
	int? Limit,
	IReadOnlyList<PublicationStatus>? Statuses
);

/// <summary>History row: one publication with the context History renders.</summary>
public record PublicationListItem {
	public required Guid Id { get; init; }
	public required Guid PostId { get; init; }
	public required string PostExcerpt { get; init; }
	public required string Status { get; init; }
	public required Guid SocialAccountId { get; init; }
	public required string AccountLabel { get; init; }
	/// <summary>Wire value of the account's network, e.g. <c>bluesky</c>.</summary>
	public required string AccountProvider { get; init; }
	public string? ExternalUrl { get; init; }
	public string? LastError { get; init; }
	public required DateTime UpdatedAt { get; init; }
	/// <summary>Failure category wire value on Failed/Paused rows, else null (#647).</summary>
	public string? FailureCategory { get; init; }
	/// <summary>Stable code for the sentence the failure carries (#2653), else null.</summary>
	public string? FailureReason { get; init; }
	/// <summary>Failing thread segment (1-based) for the failure sentence (#2653), else null.</summary>
	public int? FailureSegment { get; init; }
	/// <summary>Thread length for the failure sentence (#2653), else null.</summary>
	public int? FailureSegmentTotal { get; init; }
	/// <summary>Missing image (1-based) for the failure sentence (#2653), else null.</summary>
	public int? FailureImage { get; init; }
	/// <summary>Delivery attempts since the last retry (#647).</summary>
	public int Attempts { get; init; }
	/// <summary>True while the publication's account is Active and usable (#647).</summary>
	public bool AccountUsable { get; init; }
	/// <summary>True when a newer publication exists for the same post and account (#647).</summary>
	public bool Superseded { get; init; }
	/// <summary>Thread segments published so far (0 for a plain post, #2171).</summary>
	public int SegmentsPublished { get; init; }
	/// <summary>Total segments of the post (1 for a plain post).</summary>
	public int SegmentsTotal { get; init; } = 1;
	/// <summary>True when this destination overrides part of the post's content (#2172).</summary>
	public bool Customized { get; init; }
	/// <summary>
	/// Destinations of the post that are published; same derivation as the queue: superseded
	/// Failed rows excluded, a cancelled newest row counts zero.
	/// </summary>
	public int PublishedCount { get; init; }
	/// <summary>Destinations of the post, counted like the published ones.</summary>
	public int DestinationCount { get; init; }
	/// <summary>
	/// The post's derived status wire value, as on the queue rows: History needs it to show
	/// the same "Failed · 1/2 published" label (the label applies to a failed post).
	/// </summary>
	public string PostStatus { get; init; } = "draft";
}

public abstract record FindPublicationsResult {
	public sealed record Success(CursorPaginatedResult<PublicationListItem> Data)
		: FindPublicationsResult;

	public sealed record CursorNotFound(string Cursor) : FindPublicationsResult;
}

/// <summary>
/// Keyset (newest-first) history read over publications, joined to post excerpt and
/// account label. Read-only: no status writes — the transition service stays the ONLY
/// writer of Publication.Status.
/// </summary>
public interface IPublicationListService {
	Task<FindPublicationsResult> FindForTenantAsync(
		FindPublicationsArgs args,
		CancellationToken cancellationToken = default
	);
}

[Service(ServiceLifetime.Scoped)]
public sealed class PublicationListService : IPublicationListService {
	private const int _ExcerptLength = 280;

	private readonly AppDbContext _Db;

	public PublicationListService(AppDbContext db) {
		this._Db = db;
	}

	public async Task<FindPublicationsResult> FindForTenantAsync(
		FindPublicationsArgs args,
		CancellationToken cancellationToken = default
	) {
		this._Db.RequireTenantScope();
		var effectiveLimit = args.Limit
			?? AppEnvironment.DEFAULT_PAGE_LIMIT;

		var query = this._Db.Publication
			.AsNoTracking()
			.Where(publication => !publication.IsDeleted);

		if (!string.IsNullOrEmpty(args.Cursor)) {
			if (!Guid.TryParse(args.Cursor, out var cursorId)) {
				return new FindPublicationsResult.CursorNotFound(args.Cursor);
			}

			var cursorRow = await this._Db.Publication
				.AsNoTracking()
				.Where(publication => publication.Id == cursorId)
				.Select(publication => new { publication.UpdatedAt })
				.FirstOrDefaultAsync(cancellationToken);
			if (cursorRow is null) {
				return new FindPublicationsResult.CursorNotFound(args.Cursor);
			}

			var cursorUpdatedAt = cursorRow.UpdatedAt;
			query = query.Where(publication =>
				publication.UpdatedAt < cursorUpdatedAt
				|| (publication.UpdatedAt == cursorUpdatedAt
					&& publication.Id < cursorId));
		}

		if (args.Statuses is not null && args.Statuses.Count > 0) {
			query = query.Where(publication =>
				args.Statuses.Contains(publication.Status));
		}

		var rows = await query
			.OrderByDescending(publication => publication.UpdatedAt)
			.ThenByDescending(publication => publication.Id)
			.Take(effectiveLimit + 1)
			.Select(publication => new PublicationRow {
				Publication = publication,
				PostBody = publication.Post.Body,
				RenditionTexts = this._Db.Rendition
					.Where(rendition => rendition.PublicationId == publication.Id)
					.Select(rendition => rendition.TextOverrides)
					.FirstOrDefault(),
				Customized = this._Db.Rendition.Any(rendition => rendition.PublicationId == publication.Id),
				AccountHandle = publication.SocialAccount.DisplayHandle,
				AccountProvider = publication.SocialAccount.Provider,
				AccountUsable =
					publication.SocialAccount.Status == SocialAccountStatus.Active
					&& !publication.SocialAccount.IsDeleted,
				SegmentsPublished = this._Db.PublicationSegmentResult.Count(result =>
					result.PublicationId == publication.Id && !result.IsDeleted),
				FollowUpCount = this._Db.PostSegment.Count(segment =>
					segment.PostId == publication.PostId && !segment.IsDeleted),
			})
			.ToListAsync(cancellationToken);

		string? nextCursor = null;
		if (rows.Count > effectiveLimit) {
			rows.RemoveAt(rows.Count - 1);
			nextCursor = rows[^1]
				.Publication
				.GetRequiredId()
				.ToString();
		}

		// SQL aggregate, same derivation as the queue (PostStatusSummaryQuery).
		var supersededIds = await PostStatusSummaryQuery.SupersededIdsAsync(
			this._Db,
			rows.Select(row => row.Publication.GetRequiredId()).ToList(),
			cancellationToken
		);
		var summaries = await PostStatusSummaryQuery.SummarizeAsync(
			this._Db,
			rows.Select(row => row.Publication.PostId).Distinct().ToList(),
			cancellationToken
		);

		return new FindPublicationsResult.Success(
			new CursorPaginatedResult<PublicationListItem> {
				Data = rows
					.Select(row => PublicationListService.ToListItem(
						row,
						supersededIds.Contains(row.Publication.GetRequiredId()),
						summaries.GetValueOrDefault(row.Publication.PostId, PostStatusSummaryQuery.Empty)))
					.ToList(),
				NextCursor = nextCursor,
			}
		);
	}

	internal static PublicationListItem ToListItem(PublicationRow row, bool superseded, PostStatusSummary summary) {
		// The excerpt shows what this destination publishes: post + its rendition.
		var postBody = RenditionResolver.EffectiveRootText(row.PostBody, row.RenditionTexts);
		var failure = PublicationFailureCategoryWire.ResolveForStatus(
			row.Publication.Status, row.Publication.LastError, row.Publication.FailureReason, row.Publication.FailureDetail()
		);
		return new PublicationListItem {
			Id = row.Publication.GetRequiredId(),
			PostId = row.Publication.PostId,
			PostExcerpt = postBody.Length <= PublicationListService._ExcerptLength
				? postBody
				: postBody[..PublicationListService._ExcerptLength],
			Status = PublicationWire.FormatStatus(row.Publication.Status),
			SocialAccountId = row.Publication.SocialAccountId,
			AccountLabel = row.AccountHandle,
			AccountProvider = SocialAccountWire.FormatProvider(row.AccountProvider),
			ExternalUrl = row.Publication.ExternalUrl,
			LastError = failure.Cause,
			FailureReason = PublicationFailureCategoryWire.FormatReason(failure.Reason),
			FailureSegment = failure.Detail.Segment,
			FailureSegmentTotal = failure.Detail.SegmentTotal,
			FailureImage = failure.Detail.Image,
			FailureCategory = PublicationFailureCategoryWire.FormatForStatus(
				row.Publication.Status, row.Publication.FailureCategory, failure.Reason
			),
			Attempts = row.Publication.Attempts,
			AccountUsable = row.AccountUsable,
			Superseded = superseded,
			UpdatedAt = row.Publication.UpdatedAt,
			SegmentsPublished = row.SegmentsPublished,
			// A published publication is the thread AS IT WENT OUT: segments added to the post
			// afterwards belong to no publication yet, so they are never shown as pending (#2181).
			SegmentsTotal = row.Publication.Status == PublicationStatus.Published
				? Math.Max(1, row.SegmentsPublished)
				: row.FollowUpCount + 1,
			Customized = row.Customized,
			PublishedCount = summary.PublishedCount,
			DestinationCount = summary.DestinationCount,
			PostStatus = PostStatusDerivation.FormatPostStatus(summary.Status),
		};
	}
}

internal sealed class PublicationRow {
	public bool AccountUsable { get; init; }
	public required Publication Publication { get; init; }
	public required string PostBody { get; init; }
	public string? RenditionTexts { get; init; }
	public bool Customized { get; init; }
	public required string AccountHandle { get; init; }
	public required SocialProvider AccountProvider { get; init; }
	public int SegmentsPublished { get; init; }
	public int FollowUpCount { get; init; }
}
