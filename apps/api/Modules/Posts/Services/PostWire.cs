using PublyApp.Api.Modules.Posts.Entities;

namespace PublyApp.Api.Modules.Posts.Services;

public static class PostWire {
	public static string FormatStatus(PostStatus status) {
		return status switch {
			PostStatus.Draft => "draft",
			PostStatus.Scheduled => "scheduled",
			PostStatus.Published => "published",
			_ => throw new ArgumentOutOfRangeException(nameof(status), status, "Unhandled PostStatus"),
		};
	}

	/// <summary>
	/// Projects the live attached asset into the read-model image shape; null
	/// when the post has no image. URL follows the anonymously-served
	/// <c>/files</c> convention documented on CreateStaffUpload.
	/// </summary>
	public static PostImageReadModel? FormatImage(IPostImage? asset) {
		if (asset is null) {
			return null;
		}
		return new PostImageReadModel {
			Id = asset.GetRequiredId(),
			Position = asset.Position,
			Url = $"/files/{asset.RelativePath}",
			AltText = asset.AltText,
			WidthPx = asset.WidthPx,
			HeightPx = asset.HeightPx,
		};
	}

	/// <summary>Projects a post's live assets, already in position order.</summary>
	public static IReadOnlyList<PostImageReadModel> FormatImages(
		IEnumerable<IPostImage> assets
	) {
		return assets
			.OrderBy(asset => asset.Position)
			.Select(asset => PostWire.FormatImage(asset))
			.OfType<PostImageReadModel>()
			.ToList();
	}

	public static PostStatus? TryParseStatus(string? raw) {
		if (string.IsNullOrWhiteSpace(raw)) {
			return null;
		}
		if (string.Equals(raw, "draft", StringComparison.OrdinalIgnoreCase)) {
			return PostStatus.Draft;
		}
		if (string.Equals(raw, "scheduled", StringComparison.OrdinalIgnoreCase)) {
			return PostStatus.Scheduled;
		}
		if (string.Equals(raw, "published", StringComparison.OrdinalIgnoreCase)) {
			return PostStatus.Published;
		}
		return null;
	}
}
