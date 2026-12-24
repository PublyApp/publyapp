using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Publishing.Providers;
using PublyApp.Api.Modules.SocialAccounts.Services;

namespace PublyApp.Api.Modules.Aggregators.Adapters;

/// <summary>
/// Delivers a Facebook or Instagram post through the organisation's aggregator (#2343): loads
/// the key for ONE call, has the adapter send the post and maps its neutral answer onto the
/// <see cref="PublishResult"/> kinds the job handles. The key never enters a session or a log.
/// </summary>
public sealed class AggregatorSocialPublisher : IAggregatedPublisher {
	private readonly IAggregatorKeyStore _KeyStore;
	private readonly IReadOnlyDictionary<AggregatorKind, IAggregatorAdapter> _Adapters;

	public AggregatorSocialPublisher(
		IAggregatorKeyStore keyStore,
		IEnumerable<IAggregatorAdapter> adapters
	) {
		this._KeyStore = keyStore;
		this._Adapters = adapters.ToDictionary(adapter => adapter.Kind);
	}

	public async Task<PublishResult> PublishAsync(
		PublishRequest request,
		CancellationToken cancellationToken
	) {
		var refusal = this._Refuse(request);
		if (refusal is not null) {
			return refusal;
		}

		// _Refuse proved both are set and known.
		var kind = request.AggregatorKind.GetValueOrDefault();
		var adapter = this._Adapters[kind];
		var key = await this._KeyStore.GetAsync(kind, request.AggregatorConnectionId, cancellationToken);
		if (key is not AggregatorKeyResult.Found found) {
			// The organisation's connection is the problem, never the platform account.
			return new PublishResult.ConnectionFailure(((AggregatorKeyResult.Unusable)key).Cause);
		}

		request.OnAggregatorConnection?.Invoke(found.ConnectionId);
		if (request.OnBeforeWrite is not null) {
			await request.OnBeforeWrite(0, cancellationToken);
		}

		var result = await adapter.PublishAsync(
			new AggregatorPublishCall(
				found.Key,
				request.PublicationId,
				request.Session.Did,
				SocialAccountWire.FormatProvider(request.Provider),
				request.PostBody,
				request.IdempotencyKey
			),
			cancellationToken
		);
		// The job flags a refused key itself, from the snapshot it wrote: the key VERSION
		// this call used travels back in the failure so a rotation in flight stays valid.
		return AggregatorSocialPublisher.Map(result, found.ProtectedKey);
	}

	/// <summary>Same-key resends are deduplicated inside the window, and only when the key still exists.</summary>
	public async Task<ReconcileResult> ReconcileAsync(
		ReconcileRequest request,
		CancellationToken cancellationToken
	) {
		var cause =
			$"cannot confirm whether the {SocialAccountWire.FormatProviderLabel(request.Provider)} post was sent; check the page";
		if (request.AggregatorKind is not { } kind
			|| request.AggregatorPostId is not null
			|| !this._Adapters.TryGetValue(kind, out var adapter)
			|| adapter.Traits.IdempotencyWindow is not { } window
			|| request.TenantId is null) {
			return new ReconcileResult.NeedsReview(cause);
		}

		// A removed or rotated connection means nobody can vouch for the earlier write (#2343).
		var key = await this._KeyStore.GetAsync(kind, request.AggregatorConnectionId, cancellationToken);
		if (key is not AggregatorKeyResult.Found) {
			return new ReconcileResult.NeedsReview(((AggregatorKeyResult.Unusable)key).Cause);
		}

		return IdempotentResendRule.Evaluate(
			sameKey: !request.ResendUnderNewKey,
			request.FirstAttemptAtUtc,
			window,
			newKeyCause: cause,
			staleCause: cause
		);
	}

	public async Task<PublishResult> ReadStatusAsync(
		AggregatorKind kind,
		Guid connectionId,
		string aggregatorPostId,
		CancellationToken cancellationToken
	) {
		var key = await this._KeyStore.GetAsync(kind, connectionId, cancellationToken);
		return key is AggregatorKeyResult.Found found
			? AggregatorSocialPublisher.Map(
				await this._Adapters[kind].GetPostAsync(found.Key, aggregatorPostId, cancellationToken)
			)
			: new PublishResult.Ambiguous(((AggregatorKeyResult.Unusable)key).Cause);
	}

	// A refusal the aggregator never needs to see: nothing here is sent half-way.
	private PublishResult? _Refuse(PublishRequest request) {
		if (request.Media.Count > 0 || request.FollowUpSegments.Count > 0) {
			return new PublishResult.ContentFailure(
				"images and threads are not supported through an aggregator yet"
			);
		}

		if (request.TenantId is null
			|| request.AggregatorKind is not { } kind
			|| !this._Adapters.ContainsKey(kind)
			|| string.IsNullOrWhiteSpace(request.Session.Did)) {
			return new PublishResult.AccountFailure(
				"this account is not linked to an aggregator; re-import it"
			);
		}

		return null;
	}

	/// <summary>The one mapping from an aggregator's answer, however it arrived, to a publish result.</summary>
	internal static PublishResult Map(AggregatorPostResult result, string? protectedKey = null) {
		return AggregatorSocialPublisher._Map(result, protectedKey) with {
			SpendsKey = result is AggregatorPostResult.Failed { SpendsKey: true },
		};
	}

	private static PublishResult _Map(AggregatorPostResult result, string? protectedKey) {
		return result switch {
			AggregatorPostResult.Published published
				=> new PublishResult.Published(published.PlatformPostId, published.PlatformUrl, published.PostId),
			AggregatorPostResult.Pending pending
				=> new PublishResult.Pending(pending.PostId, pending.Cause),
			AggregatorPostResult.Failed failed => failed.Category switch {
				AggregatorErrorCategory.KeyRejected
					=> new PublishResult.ConnectionFailure(failed.Cause, InvalidateKey: true, ProtectedKey: protectedKey),
				AggregatorErrorCategory.PlanLimit
					=> new PublishResult.ConnectionFailure(failed.Cause),
				AggregatorErrorCategory.AccountProblem
					=> new PublishResult.AccountFailure(failed.Cause),
				AggregatorErrorCategory.ContentRejected or AggregatorErrorCategory.DuplicateContent
					=> new PublishResult.ContentFailure(failed.Cause),
				// A same-key replay that no longer matches the edited post: a status exists.
				AggregatorErrorCategory.ReplayDiffers
					=> new PublishResult.ContentFailure(failed.Cause, StatusExists: true),
				AggregatorErrorCategory.Transient
					=> new PublishResult.TransientFailure(failed.Cause, failed.RetryAfter),
				AggregatorErrorCategory.WriteMayHaveLanded
					=> new PublishResult.Ambiguous(failed.Cause, failed.RetryAfter),
				_ => throw new InvalidOperationException(
					$"Unhandled AggregatorErrorCategory '{failed.Category}'."
				),
			},
			_ => throw new InvalidOperationException(
				$"Unhandled AggregatorPostResult kind '{result.GetType().Name}'."
			),
		};
	}
}
