using PublyApp.Api.Modules.Publishing.Providers;

namespace PublyApp.Api.Modules.Publishing.Services;

/// <summary>
/// What the publish job calls to deliver a publication or to check an ambiguous earlier
/// write (Epic D §3). The job depends on THIS service only; the per-network adapters
/// behind <c>ISocialPublisher</c> are reached through <see cref="SocialPublishService"/>.
/// Every outcome is classified into a <see cref="PublishResult"/> kind — the service
/// never throws for classified failures.
/// </summary>
public interface ISocialPublishService {
	Task<PublishResult> PublishAsync(PublishRequest request, CancellationToken cancellationToken);

	/// <summary>
	/// READ-ONLY check of an ambiguous earlier write (#2176); never writes. The default
	/// is "cannot look it up", which parks the publication for the user to review.
	/// </summary>
	Task<ReconcileResult> ReconcileAsync(
		ReconcileRequest request,
		CancellationToken cancellationToken
	) {
		return Task.FromResult<ReconcileResult>(
			new ReconcileResult.NeedsReview("this provider cannot confirm whether the post went out")
		);
	}
}
