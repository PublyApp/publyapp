using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Aggregators.Adapters;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Publishing.Jobs;
using PublyApp.Api.Modules.Publishing.Providers;
using PublyApp.Api.Modules.SocialAccounts.Services;

namespace PublyApp.Api.Modules.Aggregators.Webhooks;

/// <summary>
/// Takes one webhook delivery of any aggregator. The signature is checked with the secret of
/// the connection named by the URL, and that connection alone decides the organisation: nothing
/// in the body can reach another one. Applying an event twice, late or out of order is safe, so
/// a delivery is applied at once and needs no record of its own.
/// </summary>
public sealed class AggregatorWebhookReceiver {
	// The aggregator gives up on a delivery that is not answered within five seconds.
	private static readonly TimeSpan _ProofTimeout = TimeSpan.FromSeconds(3);

	private readonly AppDbContext _Db;
	private readonly ICredentialProtector _Protector;
	private readonly AggregatedPublicationSettler _Settler;
	private readonly IAggregatedPublisher _Publisher;
	private readonly IReadOnlyDictionary<AggregatorKind, IAggregatorAdapter> _Adapters;

	public AggregatorWebhookReceiver(
		AppDbContext db,
		ICredentialProtector protector,
		AggregatedPublicationSettler settler,
		IAggregatedPublisher publisher,
		IEnumerable<IAggregatorAdapter> adapters
	) {
		this._Db = db;
		this._Protector = protector;
		this._Settler = settler;
		this._Publisher = publisher;
		this._Adapters = adapters.ToDictionary(adapter => adapter.Kind);
	}

	public static string SecretPurposeFor(AggregatorKind kind) {
		return $"aggregator-{AggregatorKindWire.Format(kind)}-webhook-v1";
	}

	/// <summary>
	/// False when the delivery is not provably from the aggregator, whatever the reason. True
	/// for every signed delivery, whether or not it is about one of our posts.
	/// </summary>
	public async Task<bool> ReceiveAsync(
		string kindWire,
		string connectionId,
		ReadOnlyMemory<byte> rawBody,
		IHeaderDictionary headers,
		CancellationToken cancellationToken
	) {
		if (AggregatorKindWire.Parse(kindWire) is not { } kind
			|| !this._Adapters.TryGetValue(kind, out var adapter)
			|| !Guid.TryParse(connectionId, out var id)) {
			return false;
		}

		// JUSTIFIED cross-tenant: the request has no session, the connection names the tenant.
		var connection = await this._Db.AggregatorConnection.AsNoTracking().SingleOrDefaultAsync(
			candidate => candidate.Id == id && candidate.Kind == kind && !candidate.IsDeleted,
			cancellationToken
		);
		var secret = this._Protector.Unprotect(
			connection?.ProtectedWebhookSecret, AggregatorWebhookReceiver.SecretPurposeFor(kind)
		);
		if (connection is null
			|| secret is not { Outcome: UnprotectOutcome.Ok, Plaintext: { Length: > 0 } plaintext }
			|| !adapter.VerifyWebhook(rawBody.Span, headers, plaintext)) {
			return false;
		}

		// From here on every query sees this organisation only.
		this._Db.ScopeToTenant(connection.TenantId);
		if (adapter.ParseWebhook(rawBody.Span) is { } delivery) {
			await this._ApplyAsync(kind, id, delivery, cancellationToken);
		}

		return true;
	}

	/// <summary>
	/// An event does not say how many times the post was tried, so a failure is read once before
	/// it may spend the key, or turn into "may be online". No clear answer: a content or
	/// quota event settles nothing (null, the safety read decides); for the others the key stays.
	/// </summary>
	private async Task<PublishResult?> _WithProofAsync(
		AggregatorKind kind,
		Guid connectionId,
		AggregatorEvent delivery,
		CancellationToken cancellationToken
	) {
		var result = AggregatorSocialPublisher.Map(delivery.Result);
		if (result is PublishResult.Published) {
			return result;
		}

		using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
		limit.CancelAfter(AggregatorWebhookReceiver._ProofTimeout);
		try {
			var read = await this._Publisher.ReadStatusAsync(kind, connectionId, delivery.PostId, limit.Token);
			if (result is not (PublishResult.ContentFailure or PublishResult.TransientFailure)) {
				return result with { SpendsKey = read.SpendsKey };
			}

			// The event has no try count, only the read has it. A refused post that may be online
			// (several Zernio tries) is parked; a clear refusal is applied; anything else settles
			// nothing: the safety read already queued with the post decides.
			return read switch {
				PublishResult.Ambiguous { SpendsKey: true }
					=> new PublishResult.Ambiguous(AggregatorWebhookReceiver._CauseOf(result)) { SpendsKey = true },
				PublishResult.ContentFailure or PublishResult.TransientFailure
					=> result with { SpendsKey = read.SpendsKey },
				_ => null,
			};
		} catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested) {
			return result is PublishResult.ContentFailure or PublishResult.TransientFailure ? null : result;
		}
	}

	private static string _CauseOf(PublishResult result) {
		return result switch {
			PublishResult.ContentFailure content => content.Cause,
			PublishResult.TransientFailure transient => transient.Cause,
			_ => throw new InvalidOperationException($"No cause to read on '{result.GetType().Name}'."),
		};
	}

	private async Task _ApplyAsync(
		AggregatorKind kind,
		Guid connectionId,
		AggregatorEvent delivery,
		CancellationToken cancellationToken
	) {
		// By the aggregator's id first; by our own id when its answer never reached us or when the
		// publication was sent again since.
		var publication = await this._Db.Publication.AsNoTracking()
			.Where(candidate => !candidate.IsDeleted
				&& candidate.AggregatorConnectionId == connectionId
				&& (candidate.AggregatorPostId == delivery.PostId || candidate.Id == delivery.PublicationId))
			.OrderByDescending(candidate => candidate.AggregatorPostId == delivery.PostId)
			.FirstOrDefaultAsync(cancellationToken);
		if (publication?.Id is not { } found) {
			return;
		}

		// A failure this row will ignore is not worth a read.
		var result = publication.AwaitsResultOf(delivery.PostId)
			? await this._WithProofAsync(kind, connectionId, delivery, cancellationToken)
			: AggregatorSocialPublisher.Map(delivery.Result);
		if (result is not null) {
			await this._Settler.SettleAsync(
				found, delivery.PostId, result, cancellationToken, ownSend: delivery.PublicationId == found
			);
		}
	}
}
