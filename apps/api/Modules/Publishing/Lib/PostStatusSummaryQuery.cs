using System.Linq.Expressions;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Posts.Entities;
using PublyApp.Api.Modules.Publishing.Entities;

namespace PublyApp.Api.Modules.Publishing.Lib;

/// <summary>
/// SQL form of <see cref="PostStatusDerivation.Summarize"/> and
/// <see cref="PublicationSupersession"/>, so list surfaces never load every historical row
/// of a post. Same rules: destinations are the post's live publications minus Failed ones a
/// newer row of the same account replaced (soft-deleted newer rows still replace).
/// </summary>
internal static class PostStatusSummaryQuery {
	/// <summary>
	/// What counts as a destination of a post: a publication that is not soft-deleted, minus
	/// Failed ones a newer row of the same account replaced. One rule for the status counts
	/// and for the « no destination = draft » filter of the posts list.
	/// </summary>
	public static Expression<Func<Publication, bool>> DestinationFilter(AppDbContext db) {
		var notReplaced = PublicationSupersession.IsNotSupersededIn(db.Publication);
		var failed = Expression.Constant(PublicationStatus.Failed);
		return Expression.Lambda<Func<Publication, bool>>(
			Expression.OrElse(
				Expression.NotEqual(
					Expression.Property(notReplaced.Parameters[0], nameof(Publication.Status)),
					failed
				),
				notReplaced.Body
			),
			notReplaced.Parameters
		);
	}

	/// <summary>
	/// Posts with no destination, the drafts. « NOT EXISTS (live OR replaced-failed) » is asked as
	/// two anti-joins: a live row that is not Failed (the partial unique index on post and
	/// account answers it), and a live Failed row nothing replaced (the few failed rows). Same
	/// rule as <see cref="DestinationFilter"/>; written as one OR it made the planner scan every
	/// publication of the tenant (1.1 s against 0.2 ms for a first page of 100 000 posts).
	/// </summary>
	public static Expression<Func<Post, bool>> HasNoDestination(AppDbContext db) {
		var notReplaced = PublicationSupersession.IsNotSupersededIn(db.Publication);
		return post => !db.Publication.Any(publication => publication.PostId == post.Id
				&& !publication.IsDeleted
				&& publication.Status != PublicationStatus.Failed)
			&& !db.Publication
				.Where(publication => publication.PostId == post.Id
					&& !publication.IsDeleted
					&& publication.Status == PublicationStatus.Failed)
				.Any(notReplaced);
	}

	public static async Task<Dictionary<Guid, PostStatusSummary>> SummarizeAsync(
		AppDbContext db,
		List<Guid> postIds,
		CancellationToken cancellationToken
	) {
		var destination = PostStatusSummaryQuery.DestinationFilter(db);

		var groups = await db.Publication
			.AsNoTracking()
			.Where(publication => postIds.Contains(publication.PostId)
				&& !publication.IsDeleted)
			.Where(destination)
			.GroupBy(publication => publication.PostId)
			.Select(group => new {
				PostId = group.Key,
				Total = group.Count(),
				Failed = group.Count(p => p.Status == PublicationStatus.Failed),
				Published = group.Count(p => p.Status == PublicationStatus.Published),
				Scheduled = group.Count(p => p.Status == PublicationStatus.Scheduled),
			})
			.ToListAsync(cancellationToken);

		return groups.ToDictionary(
			group => group.PostId,
			group => new PostStatusSummary(
				PostStatusDerivation.FromCounts(group.Total, group.Failed, group.Published, group.Scheduled),
				group.Published,
				group.Total
			)
		);
	}

	/// <summary>A post with no destination left: Draft, 0 of 0.</summary>
	public static readonly PostStatusSummary Empty = new(DerivedPostStatus.Draft, 0, 0);

	public static async Task<HashSet<Guid>> SupersededIdsAsync(
		AppDbContext db,
		List<Guid> publicationIds,
		CancellationToken cancellationToken
	) {
		var ids = await db.Publication
			.AsNoTracking()
			.Where(publication => publication.Id.HasValue
				&& publicationIds.Contains(publication.Id.Value))
			.Where(PublicationSupersession.IsSupersededIn(db.Publication))
			.Select(publication => publication.Id)
			.ToListAsync(cancellationToken);
		return ids.OfType<Guid>().ToHashSet();
	}
}
