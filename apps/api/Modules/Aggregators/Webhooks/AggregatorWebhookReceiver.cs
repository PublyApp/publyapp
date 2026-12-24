using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Modules.Aggregators.Adapters;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Publishing.Jobs;
using PublyApp.Api.Modules.Publishing.Lib;
using PublyApp.Api.Modules.SocialAccounts.Services;

namespace PublyApp.Api.Modules.Aggregators.Webhooks;

/// <summary>
/// Takes one webhook delivery of any aggregator. The signature is checked with the secret of
/// the connection named by the URL, and that connection alone decides the organisation: nothing
/// in the body can reach another one. Applying an event twice, late or out of order is safe, so
/// a delivery is applied at once and needs no record of its own.
/// </summary>
public sealed class AggregatorWebhookReceiver {
	private readonly AppDbContext _Db;
	private readonly ICredentialProtector _Protector;
	private readonly AggregatedPublicationSettler _Settler;
	private readonly IReadOnlyDictionary<AggregatorKind, IAggregatorAdapter> _Adapters;

	public AggregatorWebhookReceiver(
		AppDbContext db,
		ICredentialProtector protector,
		AggregatedPublicationSettler settler,
		IEnumerable<IAggregatorAdapter> adapters
	) {
		this._Db = db;
		this._Protector = protector;
		this._Settler = settler;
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
			await this._ApplyAsync(id, delivery, cancellationToken);
		}

		return true;
	}

	private async Task _ApplyAsync(
		Guid connectionId,
		AggregatorEvent delivery,
		CancellationToken cancellationToken
	) {
		// By the aggregator's id first; by our own id when its answer never reached us.
		var publicationId = await this._Db.Publication.AsNoTracking()
			.Where(publication => !publication.IsDeleted
				&& publication.AggregatorConnectionId == connectionId
				&& (publication.AggregatorPostId == delivery.PostId
					|| (publication.AggregatorPostId == null && publication.Id == delivery.PublicationId)))
			.OrderBy(publication => publication.AggregatorPostId == null)
			.Select(publication => publication.Id)
			.FirstOrDefaultAsync(cancellationToken);
		if (publicationId is { } found) {
			await this._Settler.SettleAsync(
				found,
				delivery.PostId,
				AggregatorSocialPublisher.Map(delivery.Result),
				cancellationToken,
				// A post that carries no key was sent under the first one.
				delivery.SentKey ?? PublicationIdempotencyKey.For(found)
			);
		}
	}
}
