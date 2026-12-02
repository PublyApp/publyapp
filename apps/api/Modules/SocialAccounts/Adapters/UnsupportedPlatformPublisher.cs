using System.Collections.Frozen;

using PublyApp.Api.Modules.Publishing.Providers;
using PublyApp.Api.Modules.SocialAccounts.Entities;
using PublyApp.Api.Modules.SocialAccounts.Services;

namespace PublyApp.Api.Modules.SocialAccounts.Adapters;

/// <summary>
/// Answers for a platform whose native integration does not exist yet (Facebook and
/// Instagram before the aggregator route ships). Keeping them registered means the
/// adapter table covers every <see cref="SocialProvider"/>; a publication aimed at one
/// is refused as an account problem instead of crashing the registry lookup.
/// </summary>
public sealed class UnsupportedPlatformPublisher : ISocialPublisher {
	private static readonly FrozenSet<SocialProvider> _Networks =
		new[] { SocialProvider.Facebook, SocialProvider.Instagram }.ToFrozenSet();

	public IReadOnlySet<SocialProvider> Networks {
		get { return UnsupportedPlatformPublisher._Networks; }
	}

	public Task<PublishResult> PublishAsync(
		PublishRequest request,
		CancellationToken cancellationToken
	) {
		return Task.FromResult<PublishResult>(
			new PublishResult.AccountFailure(
				$"no integration for {SocialAccountWire.FormatProviderLabel(request.Provider)} yet"
			)
		);
	}

	public Task<ReconcileResult> ReconcileAsync(
		ReconcileRequest request,
		CancellationToken cancellationToken
	) {
		return Task.FromResult<ReconcileResult>(
			new ReconcileResult.NeedsReview(
				$"no integration for {SocialAccountWire.FormatProviderLabel(request.Provider)} yet"
			)
		);
	}
}
