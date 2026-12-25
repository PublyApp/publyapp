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
	private readonly ILogger<AggregatorWebhookRegistrar> _Logger;

	public AggregatorWebhookRegistrar(
		AppDbContext db,
		ICredentialProtector protector,
		IEnumerable<IAggregatorAdapter> adapters,
		ILogger<AggregatorWebhookRegistrar> logger
	) {
		this._Logger = logger;
		this._Db = db;
		this._Protector = protector;
		this._Adapters = adapters.ToDictionary(adapter => adapter.Kind);
	}

	/// <summary>Where the aggregator reaches this installation.</summary>
	public string PublicBaseUrl { get; init; } = AppEnvironment.Instance.PUBLIC_API_BASE_URL;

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
		var url = AggregatorWebhookRegistrar.UrlFor(this.PublicBaseUrl, kind, connection.GetRequiredId());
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
		var connection = await this._LiveAsync(connectionId, cancellationToken);
		if (connection?.ProtectedWebhookSecret is null) {
			return;
		}

		if (AggregatorWebhookRegistrar.UrlFor(this.PublicBaseUrl, connection.Kind, connectionId) is not { } url) {
			this._Logger.LogWarning(
				"The webhook of connection {ConnectionId} cannot be repaired: PUBLIC_API_BASE_URL is missing or not https here",
				connectionId
			);
			return;
		}

		var now = DateTime.UtcNow;
		var due = now - AggregatorWebhookRegistrar._RepairInterval;
		// The caller just used the key, so the key was checked now. Saving or testing it moves the
		// same date and registers the webhook too. Of two workers, one matches the row.
		var claimed = await this._Holding(connection)
			.Where(row => row.Status == AggregatorConnectionStatus.Active
				&& (row.WebhookFailure == null || row.WebhookFailure == AggregatorWebhookFailure.Unreachable)
				&& (row.LastCheckedAt == null || row.LastCheckedAt < due))
			.ExecuteUpdateAsync(set => set.SetProperty(row => row.LastCheckedAt, now), cancellationToken);
		if (claimed == 1) {
			await this._SwitchOnAsync(connection, url, cancellationToken);
		}
	}

	private async Task _SwitchOnAsync(AggregatorConnection claimed, string url, CancellationToken cancellationToken) {
		var connection = claimed;
		// After an unanswered registration the aggregator may still sign with an earlier secret:
		// a webhook that is on proves nothing, so everything is sent again.
		var onlyIfOff = claimed.WebhookFailure is null;
		while (AggregatorKeyCipher.TryUnprotect(this._Protector, connection, connection.Kind) is { } apiKey
			&& this._StoredSecret(connection) is { } secret) {
			var adapter = this._Adapters[connection.Kind];
			var result = await adapter.RegisterWebhookAsync(
				new AggregatorWebhookCall(apiKey, url, secret, onlyIfOff), cancellationToken
			);
			if (await this._StoreAsync(connection, result, silentWhenDown: onlyIfOff, cancellationToken)) {
				return;
			}

			var current = await this._LiveAsync(claimed.GetRequiredId(), cancellationToken);
			if (current is null) {
				// The key was removed meanwhile: nobody else can find what this call left behind.
				if (result is WebhookRegistration.Registered orphan) {
					await adapter.UnregisterWebhookAsync(apiKey, orphan.WebhookId, cancellationToken);
				}

				return;
			}

			// The key was replaced meanwhile, and this call may have put the old secret back.
			connection = current;
			onlyIfOff = false;
		}
	}

	/// <summary>False when the connection no longer holds the key and secret that were sent.</summary>
	private async Task<bool> _StoreAsync(
		AggregatorConnection sent,
		WebhookRegistration result,
		bool silentWhenDown,
		CancellationToken cancellationToken
	) {
		var failure = (result as WebhookRegistration.Refused)?.Failure;
		if (silentWhenDown && failure == AggregatorWebhookFailure.Unreachable) {
			return await this._Holding(sent).AnyAsync(cancellationToken);
		}

		var webhookId = (result as WebhookRegistration.Registered)?.WebhookId ?? sent.AggregatorWebhookId;
		return await this._Holding(sent).ExecuteUpdateAsync(
			set => set
				.SetProperty(row => row.AggregatorWebhookId, webhookId)
				.SetProperty(row => row.WebhookFailure, failure),
			cancellationToken
		) == 1;
	}

	private Task<AggregatorConnection?> _LiveAsync(Guid connectionId, CancellationToken cancellationToken) {
		return this._Db.AggregatorConnection.AsNoTracking()
			.SingleOrDefaultAsync(row => row.Id == connectionId && !row.IsDeleted, cancellationToken);
	}

	/// <summary>The row, only while it holds the key and secret that were read.</summary>
	private IQueryable<AggregatorConnection> _Holding(AggregatorConnection read) {
		return this._Db.AggregatorConnection.Where(row => row.Id == read.Id
			&& !row.IsDeleted
			&& row.ProtectedApiKey == read.ProtectedApiKey
			&& row.ProtectedWebhookSecret == read.ProtectedWebhookSecret);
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
