using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.DI;
using PublyApp.Api.Lib.Utils;
using PublyApp.Api.Modules.Posts.Entities;
using PublyApp.Api.Modules.Publishing.Lib;

namespace PublyApp.Api.Modules.Posts.Services;

public record CreatePostArgs(
	Guid TenantId,
	Guid? ProjectId,
	string Body,
	Guid CreatedByUserId,
	IReadOnlyList<string>? Segments = null
);

public record UpdatePostArgs(
	Guid TenantId,
	Guid PostId,
	PatchField<Guid?> ProjectId,
	string? Body,
	PatchField<string?> ImageAltText,
	// Follow-up segments (thread, #2171): null leaves them untouched, an empty
	// list removes them all, otherwise they replace the post's follow-ups.
	IReadOnlyList<string>? Segments = null,
	// Which stored segment each entry of Segments continues (null = a new segment),
	// so a reorder or removal keeps every segment's images with ITS text (#2181).
	// Absent = entries match the stored segments by position.
	IReadOnlyList<Guid?>? SegmentIds = null
);

/// <summary>The derived statuses the posts list can be narrowed to.</summary>
public static class PostStatusFilter {
	public const string Draft = "draft";
}

public record FindPostsArgs(
	Guid Cursor,
	int? Limit,
	string? SortId,
	SortOrder? SortOrder,
	string? Search,
	// Only posts with this derived status; null keeps every post.
	string? Status = null
) {
	public const string DefaultSortId = "created_at";
}

public interface IPostService {
	Task<Post> CreateAsync(
		CreatePostArgs args,
		CancellationToken cancellationToken = default);

	Task<bool> ProjectExistsForTenantAsync(
		Guid projectId,
		CancellationToken cancellationToken = default);

	Task<FindPostsResult> FindForTenantAsync(
		FindPostsArgs args,
		CancellationToken cancellationToken = default);

	Task<Post?> GetByIdForTenantAsync(
		Guid id,
		CancellationToken cancellationToken = default);

	Task<UpdatePostResult> UpdateForTenantAsync(
		UpdatePostArgs args,
		CancellationToken cancellationToken = default);

	/// <summary>The post's follow-up segments (segments 2..N) in order.</summary>
	Task<IReadOnlyList<PostSegmentReadModel>> FindSegmentsAsync(
		Guid postId,
		CancellationToken cancellationToken = default);

	/// <summary>How many leading segments are already published (read-only in the editor).</summary>
	Task<int> GetPublishedSegmentCountAsync(
		Guid postId,
		CancellationToken cancellationToken = default);

	/// <summary>
	/// Wire status (draft/scheduled/published/partial/failed) of each post, DERIVED from its
	/// publications (Epic D §2). A post with no destination is "draft". The stored
	/// <c>Post.Status</c> column is never read for the API.
	/// </summary>
	Task<IReadOnlyDictionary<Guid, string>> FindDerivedStatusesAsync(
		IReadOnlyCollection<Guid> postIds,
		CancellationToken cancellationToken = default);

	Task<bool> DeleteForTenantAsync(
		Guid tenantId,
		Guid id,
		CancellationToken cancellationToken = default);
}

public abstract record FindPostsResult {
	public sealed record Success(
		CursorPaginatedResult<PostListItem> Data
	) : FindPostsResult;

	public sealed record CursorNotFound(
		string Cursor
	) : FindPostsResult;

	public sealed record InvalidSortId(
		string SortId
	) : FindPostsResult;
}

public abstract record UpdatePostResult {
	/// <param name="ReleasedImagePaths">Blobs of images dropped with removed segments: the
	/// handler releases their upload references after the commit (#807 F5).</param>
	public sealed record Success(Post Post, IReadOnlyList<string>? ReleasedImagePaths = null)
		: UpdatePostResult;

	/// <summary>A submitted segment id is not a segment of this post (#2181).</summary>
	public sealed record SegmentNotFound : UpdatePostResult;

	public sealed record NotFound : UpdatePostResult;

	public sealed record ProjectNotFound(Guid ProjectId) : UpdatePostResult;

	public sealed record ImageMissing : UpdatePostResult;

	/// <summary>The edit would change or drop an already-published segment.</summary>
	public sealed record SegmentsLocked : UpdatePostResult;
}

/// <summary>One follow-up segment: <see cref="Number"/> is its 1-based place in the thread (2..N).</summary>
public record PostSegmentReadModel {
	/// <summary>Stable id: image routes and <c>segmentIds</c> on update refer to it (#2181).</summary>
	public required Guid Id { get; init; }
	public required int Number { get; init; }
	public required string Body { get; init; }
	/// <summary>The segment's own images in publish order (up to four).</summary>
	public required IReadOnlyList<PostImageReadModel> Images { get; init; }
}

public record PostListItem {
	public required Guid Id { get; init; }
	public required Guid? ProjectId { get; init; }
	public required string Status { get; init; }
	public required string BodyPreview { get; init; }
	public required Guid CreatedByUserId { get; init; }
	public required DateTime CreatedAt { get; init; }
	public required DateTime UpdatedAt { get; init; }
	/// <summary>The first image; kept for one release for old clients (use <see cref="Images"/>).</summary>
	public required PostImageReadModel? Image { get; init; }
	public required IReadOnlyList<PostImageReadModel> Images { get; init; }
}

/// <summary>
/// The attached post image projection served by detail and list read models.
/// URL follows the anonymously-served <c>/files</c> convention documented on
/// CreateStaffUpload: world-readable by URL, no tenant scoping, no expiry.
/// </summary>
public record PostImageReadModel {
	public required Guid Id { get; init; }
	public required int Position { get; init; }
	public required string Url { get; init; }
	public required string? AltText { get; init; }
	public required int WidthPx { get; init; }
	public required int HeightPx { get; init; }
}

[Service(ServiceLifetime.Scoped)]
public class PostService : IPostService {
	private const int _BodyPreviewLength = 280;

	private readonly AppDbContext _DbContext;
	private readonly ILogger<PostService> _Logger;

	public PostService(
		AppDbContext dbContext,
		ILogger<PostService> logger
	) {
		this._DbContext = dbContext;
		this._Logger = logger;
	}

	public async Task<Post> CreateAsync(
		CreatePostArgs args,
		CancellationToken cancellationToken = default
	) {
		var post = new Post {
			TenantId = args.TenantId,
			ProjectId = args.ProjectId,
			Body = args.Body,
			Status = PostStatus.Draft,
			CreatedByUserId = args.CreatedByUserId
		};
		// Minted up front so the follow-up segment rows can reference it in one save.
		var postId = Guid.CreateVersion7();
		post.Id = postId;

		await this._DbContext.Post.AddAsync(post, cancellationToken);
		var followUps = args.Segments ?? [];
		for (var index = 0; index < followUps.Count; index++) {
			this._DbContext.PostSegment.Add(new PostSegment {
				TenantId = args.TenantId,
				PostId = postId,
				Position = index + 1,
				Body = followUps[index],
			});
		}

		await this._DbContext.SaveChangesAsync(cancellationToken);

		if (this._Logger.IsEnabled(LogLevel.Information)) {
			this._Logger.LogInformation(
				"Created post {PostId} for tenant {TenantId} "
				+ "by user {UserId}",
				post.GetRequiredId(),
				args.TenantId,
				args.CreatedByUserId
			);
		}

		return post;
	}

	public async Task<FindPostsResult> FindForTenantAsync(
		FindPostsArgs args,
		CancellationToken cancellationToken = default
	) {
		this._DbContext.RequireTenantScope();
		var cursor = args.Cursor;
		var effectiveLimit = args.Limit
			?? AppEnvironment.DEFAULT_PAGE_LIMIT;
		var effectiveSortOrder = args.SortOrder ?? SortOrder.Desc;
		var effectiveSortId = args.SortId ?? "created_at";

		var sortFieldHandlers =
			new Dictionary<string, CursorSortFieldHandler<Post>>(
				StringComparer.OrdinalIgnoreCase
			) {
				["created_at"] = CursorSortFieldHandlerFactory.Create<Post, DateTime, Guid?>(
					cursorLookupQuery: () => this._DbContext.Post
						.AsNoTracking()
						.Where(p => !p.IsDeleted),
					keySelector: p => p.CreatedAt,
					idSelector: p => p.Id,
					cancellationToken
				),
				["updated_at"] = CursorSortFieldHandlerFactory.Create<Post, DateTime, Guid?>(
					cursorLookupQuery: () => this._DbContext.Post
						.AsNoTracking()
						.Where(p => !p.IsDeleted),
					keySelector: p => p.UpdatedAt,
					idSelector: p => p.Id,
					cancellationToken
				),
			};

		if (!sortFieldHandlers.TryGetValue(
			effectiveSortId, out CursorSortFieldHandler<Post>? handler
		)) {
			return new FindPostsResult.InvalidSortId(
				effectiveSortId
			);
		}

		IQueryable<Post> query =
			from p in this._DbContext.Post.AsNoTracking()
			where !p.IsDeleted
			select p;

		if (args.Status == PostStatusFilter.Draft) {
			// A draft has no destination: asked in the database, so the page and its cursor are cut
			// from drafts only.
			query = query.Where(PostStatusSummaryQuery.HasNoDestination(this._DbContext));
		}

		if (!string.IsNullOrWhiteSpace(args.Search)) {
			var pattern = "%" + LikePatternUtils.EscapeLikePattern(
				args.Search.Trim()
			) + "%";
			query = query.Where(p => EF.Functions.ILike(
				p.Body, pattern, LikePatternUtils.LikeEscapeChar
			));
		}

		if (cursor != Guid.Empty) {
			var cursorValue = await handler.GetCursorValue(cursor);
			if (cursorValue is null) {
				return new FindPostsResult.CursorNotFound(
					cursor.ToString()
				);
			}

			query = handler.ApplyFilter(
				query,
				cursorValue,
				effectiveSortOrder == SortOrder.Asc
			);
		}

		var orderedQuery = handler.ApplyOrdering(
			query,
			effectiveSortOrder == SortOrder.Asc
		);

		var results = await orderedQuery
			.Take(effectiveLimit + 1)
			.ToListAsync(cancellationToken);

		string? nextCursor = null;
		if (results.Count > effectiveLimit) {
			results.RemoveAt(results.Count - 1);
			nextCursor = results.Last().GetRequiredId().ToString();
		}

		// One batched lookup for the page's live image assets (up to four per post).
		var pagePostIds = results
			.Select(p => p.GetRequiredId())
			.ToList();
		var pageAssets = await (
			from a in this._DbContext.PostMediaAsset.AsNoTracking()
			where pagePostIds.Contains(a.PostId)
				&& !a.IsDeleted
			orderby a.Position
			select a
		).ToListAsync(cancellationToken);
		var assetsByPost = pageAssets.ToLookup(a => a.PostId);

		var statuses = await this.FindDerivedStatusesAsync(pagePostIds, cancellationToken);
		var items = results.Select(p => PostService.ToListItem(
			p,
			statuses[p.GetRequiredId()],
			assetsByPost[p.GetRequiredId()].ToList()
		)).ToList();

		return new FindPostsResult.Success(
			new CursorPaginatedResult<PostListItem> {
				Data = items,
				NextCursor = nextCursor,
			}
		);
	}

	public async Task<Post?> GetByIdForTenantAsync(
		Guid id,
		CancellationToken cancellationToken = default
	) {
		this._DbContext.RequireTenantScope();
		var postQuery =
			from p in this._DbContext.Post
			where p.Id == id
				&& !p.IsDeleted
			select p;

		return await postQuery.FirstOrDefaultAsync(cancellationToken);
	}

	public async Task<UpdatePostResult> UpdateForTenantAsync(
		UpdatePostArgs args,
		CancellationToken cancellationToken = default
	) {
		var tenantId = args.TenantId;
		var id = args.PostId;
		var post = await this.GetByIdForTenantAsync(
			id, cancellationToken
		);

		if (post is null) {
			return new UpdatePostResult.NotFound();
		}

		// Moving follow-ups parks rows on negative positions before the final write, by id or
		// by position alike: one transaction keeps the two saves atomic (#2181).
		IDbContextTransaction? transaction = args.Segments is null
			? null
			: await this._DbContext.Database.BeginTransactionAsync(cancellationToken);
		await using var transactionScope = transaction;
		var applied = await this._ApplySegmentsAsync(post, args, cancellationToken);
		if (applied.Locked) {
			return new UpdatePostResult.SegmentsLocked();
		}

		if (applied.UnknownSegment) {
			return new UpdatePostResult.SegmentNotFound();
		}

		if (args.Body is not null) {
			post.Body = args.Body;
		}

		if (args.ImageAltText.IsPresent
			&& !await this._PatchFirstImageAltTextAsync(id, args.ImageAltText.Value, cancellationToken)) {
			return new UpdatePostResult.ImageMissing();
		}

		if (args.ProjectId.IsPresent) {
			var projectId = args.ProjectId.Value;
			if (projectId.HasValue
				&& !await this.ProjectExistsForTenantAsync(projectId.Value, cancellationToken)) {
				return new UpdatePostResult.ProjectNotFound(projectId.Value);
			}

			post.ProjectId = projectId;
		}

		await this._DbContext.SaveChangesAsync(cancellationToken);
		if (transaction is not null) {
			await transaction.CommitAsync(cancellationToken);
		}

		if (this._Logger.IsEnabled(LogLevel.Information)) {
			this._Logger.LogInformation(
				"Updated post {PostId} for tenant {TenantId}",
				id,
				tenantId
			);
		}

		return new UpdatePostResult.Success(post, applied.ReleasedImagePaths);
	}

	// Legacy single-image alt-text patch: targets the FIRST image (the per-image route is
	// PATCH /posts/{id}/images/{assetId}). A patch without an image is a named validation
	// refusal, not a silent no-op.
	private async Task<bool> _PatchFirstImageAltTextAsync(
		Guid postId,
		string? altText,
		CancellationToken cancellationToken
	) {
		var asset = await (
			from a in this._DbContext.PostMediaAsset
			where a.PostId == postId
				&& !a.IsDeleted
			orderby a.Position
			select a
		).FirstOrDefaultAsync(cancellationToken);
		if (asset is null) {
			return false;
		}

		asset.AltText = altText;
		asset.UpdatedAt = DateTime.UtcNow;
		return true;
	}

	private sealed record AppliedSegments(
		bool Locked,
		bool UnknownSegment,
		IReadOnlyList<string> ReleasedImagePaths
	) {
		public static readonly AppliedSegments Untouched = new(false, false, []);
	}

	/// <summary>
	/// Stages the follow-up replacement and enforces the read-only rule for
	/// already-published segments of a thread. Nothing is changed when the edit is
	/// refused. A segment keeps its images while it stays (matched by id when the
	/// request names ids, else by position); the images of a removed segment are
	/// staged for hard deletion and their blob paths returned for release (#2181).
	/// </summary>
	private async Task<AppliedSegments> _ApplySegmentsAsync(
		Post post,
		UpdatePostArgs args,
		CancellationToken cancellationToken
	) {
		if (args.Segments is null && args.Body is null) {
			return AppliedSegments.Untouched;
		}

		var postId = post.GetRequiredId();
		var existing = await (
			from segment in this._DbContext.PostSegment
			where segment.PostId == postId && !segment.IsDeleted
			orderby segment.Position
			select segment
		).ToListAsync(cancellationToken);

		// The stored segment each requested follow-up continues (null = a new one).
		var matched = new List<PostSegment?>();
		if (args.Segments is not null) {
			for (var index = 0; index < args.Segments.Count; index++) {
				var wanted = args.SegmentIds?[index];
				var current = wanted is { } id
					? existing.FirstOrDefault(segment => segment.Id == id)
					: args.SegmentIds is null
						? existing.FirstOrDefault(segment => segment.Position == index + 1)
						: null;
				if (wanted is not null && current is null) {
					return new AppliedSegments(false, true, []);
				}

				matched.Add(current);
			}
		}

		var published = existing.Count > 0
			? await ThreadSegments.PublishedSegmentCountAsync(
				this._DbContext, postId, cancellationToken
			)
			: 0;
		if (published > 0) {
			var before = new List<string> { post.Body };
			before.AddRange(existing.Select(segment => segment.Body));
			var after = new List<string> { args.Body ?? post.Body };
			after.AddRange(args.Segments ?? existing.Select(segment => segment.Body).ToList());
			for (var index = 0; index < published; index++) {
				if (index >= after.Count || after[index] != before[index]) {
					return new AppliedSegments(true, false, []);
				}

				// A published follow-up must still be the SAME segment, in the same place.
				if (index > 0 && args.Segments is not null
					&& (index - 1 >= existing.Count
						|| !object.ReferenceEquals(matched[index - 1], existing[index - 1]))) {
					return new AppliedSegments(true, false, []);
				}
			}
		}

		if (args.Segments is null) {
			return AppliedSegments.Untouched;
		}

		var kept = matched.OfType<PostSegment>().ToHashSet();
		var surplus = existing.Where(segment => !kept.Contains(segment)).ToList();
		// A removed row still holds its slot until saved: a new row landing on it counts too.
		var moves = matched.Index().Any(entry =>
				entry.Item is not null && entry.Item.Position != entry.Index + 1)
			|| surplus.Any(segment => segment.Position <= args.Segments.Count);
		if (moves) {
			// The unique (post, position) index is checked row by row: park every stored
			// row on a free negative slot first, then assign the final positions.
			for (var index = 0; index < existing.Count; index++) {
				existing[index].Position = -(index + 1);
			}

			await this._DbContext.SaveChangesAsync(cancellationToken);
		}

		for (var index = 0; index < args.Segments.Count; index++) {
			var current = matched[index];
			if (current is null) {
				this._DbContext.PostSegment.Add(new PostSegment {
					TenantId = post.TenantId,
					PostId = postId,
					Position = index + 1,
					Body = args.Segments[index],
				});
				continue;
			}

			if (current.Position != index + 1) {
				current.Position = index + 1;
				current.UpdatedAt = DateTime.UtcNow;
			}

			if (current.Body != args.Segments[index]) {
				current.Body = args.Segments[index];
				current.UpdatedAt = DateTime.UtcNow;
			}
		}

		var released = new List<string>();
		if (surplus.Count > 0) {
			var surplusIds = surplus.Select(segment => segment.GetRequiredId()).ToHashSet();
			// A post holds at most a few dozen segment images: filter in memory.
			var segmentImages = await (
				from asset in this._DbContext.PostSegmentMediaAsset
				where asset.PostId == postId
					&& !asset.IsDeleted
				select asset
			).ToListAsync(cancellationToken);
			var orphanImages = segmentImages
				.Where(asset => surplusIds.Contains(asset.SegmentId))
				.ToList();
			this._DbContext.ForceHardDeleteRange(orphanImages);
			released.AddRange(orphanImages.Select(asset => asset.RelativePath));
		}

		foreach (var gone in surplus) {
			this._DbContext.PostSegment.Remove(gone);
		}

		await ThreadSegments.PruneTextOverridesAsync(
			this._DbContext, postId, args.Segments.Count + 1, cancellationToken
		);

		return new AppliedSegments(false, false, released);
	}

	public async Task<IReadOnlyList<PostSegmentReadModel>> FindSegmentsAsync(
		Guid postId,
		CancellationToken cancellationToken = default
	) {
		this._DbContext.RequireTenantScope();
		var segments = await (
			from segment in this._DbContext.PostSegment.AsNoTracking()
			where segment.PostId == postId
				&& !segment.IsDeleted
			orderby segment.Position
			select segment
		).ToListAsync(cancellationToken);
		if (segments.Count == 0) {
			return [];
		}

		var images = await (
			from asset in this._DbContext.PostSegmentMediaAsset.AsNoTracking()
			where asset.PostId == postId
				&& !asset.IsDeleted
			orderby asset.Position
			select asset
		).ToListAsync(cancellationToken);
		var bySegment = images.ToLookup(asset => asset.SegmentId);
		return segments
			.Select(segment => new PostSegmentReadModel {
				Id = segment.GetRequiredId(),
				Number = segment.Position + 1,
				Body = segment.Body,
				Images = PostWire.FormatImages(bySegment[segment.GetRequiredId()]),
			})
			.ToList();
	}

	public async Task<int> GetPublishedSegmentCountAsync(
		Guid postId,
		CancellationToken cancellationToken = default
	) {
		this._DbContext.RequireTenantScope();
		return await ThreadSegments.PublishedSegmentCountAsync(
			this._DbContext, postId, cancellationToken
		);
	}

	public async Task<bool> DeleteForTenantAsync(
		Guid tenantId,
		Guid id,
		CancellationToken cancellationToken = default
	) {
		var post = await this.GetByIdForTenantAsync(
			id, cancellationToken
		);

		if (post is null) {
			return false;
		}

		this._DbContext.Post.Remove(post);
		await this._DbContext.SaveChangesAsync(cancellationToken);

		if (this._Logger.IsEnabled(LogLevel.Information)) {
			this._Logger.LogInformation(
				"Deleted post {PostId} for tenant {TenantId}",
				id,
				tenantId
			);
		}

		return true;
	}

	public async Task<bool> ProjectExistsForTenantAsync(
		Guid projectId,
		CancellationToken cancellationToken = default
	) {
		this._DbContext.RequireTenantScope();
		return await (
			from project in this._DbContext.Project.AsNoTracking()
			where project.Id == projectId
				&& !project.IsDeleted
			select project.Id
		).AnyAsync(cancellationToken);
	}

	public async Task<IReadOnlyDictionary<Guid, string>> FindDerivedStatusesAsync(
		IReadOnlyCollection<Guid> postIds,
		CancellationToken cancellationToken = default
	) {
		var ids = postIds.ToList();
		var summaries = await PostStatusSummaryQuery.SummarizeAsync(
			this._DbContext, ids, cancellationToken
		);
		return ids.ToDictionary(
			id => id,
			id => PostStatusDerivation.FormatPostStatus(
				summaries.GetValueOrDefault(id, PostStatusSummaryQuery.Empty).Status
			)
		);
	}

	internal static PostListItem ToListItem(
		Post post,
		string status,
		IReadOnlyList<PostMediaAsset> assets
	) {
		return new PostListItem {
			Id = post.GetRequiredId(),
			ProjectId = post.ProjectId,
			Status = status,
			BodyPreview = post.Body.Length <= PostService._BodyPreviewLength
				? post.Body
				: post.Body[..PostService._BodyPreviewLength],
			CreatedByUserId = post.CreatedByUserId,
			CreatedAt = post.CreatedAt,
			UpdatedAt = post.UpdatedAt,
			Image = PostWire.FormatImage(assets.OrderBy(a => a.Position).FirstOrDefault()),
			Images = PostWire.FormatImages(assets),
		};
	}
}
