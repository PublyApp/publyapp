using PublyApp.Api.Modules.Posts.Entities;

namespace PublyApp.Api.Modules.Posts.Services;

public static class PostWire {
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
}
