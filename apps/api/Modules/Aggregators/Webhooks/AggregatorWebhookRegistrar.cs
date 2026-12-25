using System.Security.Cryptography;

using Microsoft.EntityFrameworkCore;

using PublyApp.Api.Data.DbContext;
using PublyApp.Api.Lib;
using PublyApp.Api.Lib.Routes;
using PublyApp.Api.Modules.Aggregators.Entities;
using PublyApp.Api.Modules.Aggregators.Ports;
using PublyApp.Api.Modules.Aggregators.Services;
using PublyApp.Api.Modules.SocialAccounts.Services;

namespace PublyApp.Api.Modules.Aggregators.Webhooks;

/// <summary>
/// Keeps the webhook of an organisation's connection in step with its key. A refusal never
/// blocks the key: publishing works without a webhook, results only arrive later.
/// </summary>
public sealed class AggregatorWebhookRegistrar {
	private const int _SecretBytes = 32;
	private static readonly TimeSpan _RepairInterval = TimeSpan.FromHours(1);

	private readonly AppDbContext _Db;
	private readonly ICredentialProtector _Protector;
	private readonly IReadOnlyDictionary<AggregatorKind, IAggregatorAdapter> _Adapters;

	public AggregatorWebhookRegistrar(
		AppDbContext db,
		ICredentialProtector protector,
		IEnumerable<IAggregatorAdapter> adapters
	) {
		this._Db = db;
		this._Protector = protector;
		this._Adapters = adapters.ToDictionary(adapter => adapter.Kind);
	}

	/// <summary>The public address of a connection, or null when the aggregator could not reach it.</summary>
	public static string? UrlFor(string publicBaseUrl, AggregatorKind kind, Guid connectionId) {
		return Uri.TryCreate(publicBaseUrl, UriKind.Absolute, out var root) && root.Scheme == Uri.UriSchemeHttps
			? publicBaseUrl.TrimEnd('/') + Routes.Aggregators.Anonymous.Webhook
				.Replace("{kind}", AggregatorKindWire.Format(kind), StringComparison.Ordinal)
				.Replace("{connectionId}", connectionId.ToString(), StringComparison.Ordinal)
			: null;
	}

	/// <summary>Creates or repairs the webhook of a connection whose key was just checked.</summary>
	public async Task RegisterAsync(AggregatorConnection connection, CancellationToken cancellationToken) {
		this._Db.RequireTenantScope();
		var kind = connection.Kind;
		var url = AggregatorWebhookRegistrar.UrlFor(
			AppEnvironment.Instance.PUBLIC_API_BASE_URL, kind, connection.GetRequiredId()
		);
		if (url is null) {
			connection.WebhookFailure = AggregatorWebhookFailure.NoPublicAddress;
			await this._Db.SaveChangesAsync(cancellationToken);
			return;
		}

		if (AggregatorKeyCipher.TryUnprotect(this._Protector, connection, kind) is not { } apiKey) {
			return;
		}

		// Stored before the call: a delivery signed with the secret can arrive before the call
		// returns, and until it returns nothing says that results reach us.
		var secret = this._Secret(connection);
		connection.WebhookFailure = AggregatorWebhookFailure.Unreachable;
		await this._Db.SaveChangesAsync(cancellationToken);
		var result = await this._Adapters[kind].RegisterWebhookAsync(
			new AggregatorWebhookCall(apiKey, url, secret), cancellationToken
		);
		connection.AggregatorWebhookId = result is WebhookRegistration.Registered registered
			? registered.WebhookId
			: connection.AggregatorWebhookId;
		connection.WebhookFailure = (result as WebhookRegistration.Refused)?.Failure;
		await this._Db.SaveChangesAsync(cancellationToken);
	}

	/// <summary>
	/// For a result the webhook should have brought: switches the webhook on again if the
	/// aggregator switched it off or lost it. At most once an hour per connection, and never
	/// after a refusal the card already shows. Only a new refusal is stored; an aggregator that
	/// does not answer says nothing about the webhook.
	/// </summary>
	public async Task RepairAsync(Guid connectionId, CancellationToken cancellationToken) {
		this._Db.RequireTenantScope();
		var now = DateTime.UtcNow;
		var due = now - AggregatorWebhookRegistrar._RepairInterval;
		// The caller just used the key, so the key was checked now. Saving or testing it moves the
		// same date and registers the webhook too. Of two workers, one matches the row.
		var claimed = await this._Db.AggregatorConnection
			.Where(candidate => candidate.Id == connectionId
				&& !candidate.IsDeleted
				&& candidate.Status == AggregatorConnectionStatus.Active
				&& candidate.ProtectedWebhookSecret != null
				&& (candidate.WebhookFailure == null
					|| candidate.WebhookFailure == AggregatorWebhookFailure.Unreachable)
				&& (candidate.LastCheckedAt == null || candidate.LastCheckedAt < due))
			.ExecuteUpdateAsync(set => set.SetProperty(row => row.LastCheckedAt, now), cancellationToken);
		var connection = claimed == 0
			? null
			: await this._Db.AggregatorConnection.AsNoTracking()
				.SingleOrDefaultAsync(row => row.Id == connectionId && !row.IsDeleted, cancellationToken);
		if (connection is null
			|| AggregatorWebhookRegistrar.UrlFor(
				AppEnvironment.Instance.PUBLIC_API_BASE_URL, connection.Kind, connectionId
			) is not { } url
			|| AggregatorKeyCipher.TryUnprotect(this._Protector, connection, connection.Kind) is not { } apiKey
			|| this._StoredSecret(connection) is not { } secret) {
			return;
		}

		var result = await this._Adapters[connection.Kind].RegisterWebhookAsync(
			new AggregatorWebhookCall(apiKey, url, secret, OnlyIfOff: true), cancellationToken
		);
		var failure = (result as WebhookRegistration.Refused)?.Failure;
		if (failure == AggregatorWebhookFailure.Unreachable) {
			return;
		}

		var webhookId = (result as WebhookRegistration.Registered)?.WebhookId ?? connection.AggregatorWebhookId;
		// An answer about a key that was replaced or removed meanwhile is worth nothing.
		await this._Db.AggregatorConnection
			.Where(row => row.Id == connectionId
				&& !row.IsDeleted
				&& row.ProtectedApiKey == connection.ProtectedApiKey)
			.ExecuteUpdateAsync(
				set => set
					.SetProperty(row => row.AggregatorWebhookId, webhookId)
					.SetProperty(row => row.WebhookFailure, failure),
				cancellationToken
			);
	}

	/// <summary>
	/// Deletes the webhook with the key that is about to be erased; false when the aggregator
	/// kept it. What it still sends is refused once the connection is gone.
	/// </summary>
	public async Task<bool> UnregisterAsync(AggregatorKind kind, CancellationToken cancellationToken) {
		this._Db.RequireTenantScope();
		var connection = await this._Db.AggregatorConnection.AsNoTracking().FirstOrDefaultAsync(
			candidate => candidate.Kind == kind && !candidate.IsDeleted, cancellationToken
		);
		if (connection?.AggregatorWebhookId is not { } webhookId) {
			return true;
		}

		return AggregatorKeyCipher.TryUnprotect(this._Protector, connection, kind) is { } apiKey
			&& await this._Adapters[kind].UnregisterWebhookAsync(apiKey, webhookId, cancellationToken) is null;
	}

	private string _Secret(AggregatorConnection connection) {
		if (this._StoredSecret(connection) is { } known) {
			return known;
		}

		var secret = Convert.ToHexStringLower(
			RandomNumberGenerator.GetBytes(AggregatorWebhookRegistrar._SecretBytes)
		);
		connection.ProtectedWebhookSecret = this._Protector.Protect(
			secret, AggregatorWebhookReceiver.SecretPurposeFor(connection.Kind)
		);
		return secret;
	}

	private string? _StoredSecret(AggregatorConnection connection) {
		return this._Protector.Unprotect(
			connection.ProtectedWebhookSecret, AggregatorWebhookReceiver.SecretPurposeFor(connection.Kind)
		) is { Outcome: UnprotectOutcome.Ok, Plaintext: { Length: > 0 } known }
			? known
			: null;
	}
}
