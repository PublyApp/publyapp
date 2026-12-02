# Social account connection behind a port — design

**Status:** Design only; nothing in this record is implemented.

**Date:** 2026-12-02

**Scope:** every API path that connects, reconnects, disconnects, opens a session for or
refreshes a social account (Bluesky, Mastodon, Pixelfed, Discord webhook), plus the
aggregator-imported accounts specified in
[`2026-11-14-spec-zernio-provider.md`](2026-11-14-spec-zernio-provider.md).

**Rule:** [`docs/conventions/ports-and-adapters.md`](../conventions/ports-and-adapters.md).
One adapter per network implements every port that talks to that network's API; the
business code calls a service, never a port; only wiring and tests import adapters.

## Decision summary

1. Publishing already follows the rule (`SocialPublishService` → `SocialAdapterRegistry`
   → `ISocialPublisher`). Connecting is the remaining gap: three networks are connected
   through three unrelated shapes, and two of them call a network client from a service.
2. Add four small connect ports, not one god `ISocialConnector`: a one-shot credential
   connector, a two-step OAuth connector, an optional token revoker, and an optional
   limits refresher. Interface segregation is driven by the actual call sites.
3. Add `SocialAccountConnectionService`: the only class the connect/reconnect/disconnect
   handlers call. It owns quota, OAuth state, credential encryption, identity dedupe,
   status changes and the adapter choice; it calls the ports through the existing
   registry. It depends on `DbContext`, `ICredentialProtector` and the registry only —
   never on another service (the hard rule in
   [`docs/guides/csharp-coding-standards.md`](../guides/csharp-coding-standards.md)).
4. Add `SocialSessionService`: the publish job's session open becomes service → registry
   → `ISocialSessionProvider`, the same shape #2528 gave publishing. The service loads
   the account and its stored protected blob; each network adapter unprotects it with
   its own helper and only translates.
5. Each network ends with **one adapter class** that implements all of its ports:
   `MastodonSocialAdapter` (publisher, OAuth, revoker, refresher, session),
   `BlueskySocialAdapter` (publisher, connector, session),
   `DiscordWebhookSocialAdapter` (publisher, connector, session). The eight transitional
   classes (`MastodonOAuthService`, `DiscordWebhookConnectService`,
   `DiscordWebhookClient`, the three `*SessionAdapter`s, `RoutingSocialSessionAdapter`,
   `UnimplementedSocialSessionAdapter`) are deleted.
6. Aggregated accounts do not go through `ISocialConnector`: their "connect" is an
   organisation key plus a bulk import, which is Zernio's API, so it stays behind
   `IAggregatorAdapter`. The session and publisher seams get an explicit delivery-route
   branch so a native and an aggregated account of the same platform can coexist.

---

## 1. Today

### 1.1 Flow inventory

All paths are under `apps/api/Modules/SocialAccounts` unless a fuller path is given.
"HTTP" means an outbound network call; "writes" means rows this path persists itself.

| # | Flow | Trigger → handler | Which code runs | HTTP | Writes |
|---|------|-------------------|-----------------|------|--------|
| 1 | Bluesky connect | `POST /social-accounts/connect` → `Handlers/Tenant/CreateSocialAccountForTenant.cs:63` (`:93` calls the service) | `Services/SocialAccountService.cs:344-406` | `IBlueskyClient.CreateSessionAsync` at `:350` | `social_accounts` (protect at `:379`, insert `:400-405`) |
| 2 | Bluesky reconnect | `POST /social-accounts/{id}/reconnect` → `ReconnectSocialAccountForTenant.cs:43` (`:82`) | `SocialAccountService.cs:408-462`: provider guard `:433`, session `:437`, protect `:451` | same client | `social_accounts` update |
| 3 | Mastodon/Pixelfed OAuth start | `POST /social-accounts/mastodon/start` → `StartMastodonConnectForTenant.cs:61` (`:88`) | `Providers/Mastodon/MastodonOAuthService.cs:121-208`: host guard `:128`, app lookup/registration `:150` → `:418-511`, PKCE probe `:174`, state insert `:178-189`, URL build `:202-207` | `IMastodonClient.RegisterAppAsync`, `SupportsPkceAsync` (implemented by `MastodonSocialAdapter.Client.cs:18,37`) | `oauth_state`, `oauth_app_registrations` (reservation row) |
| 4 | Mastodon/Pixelfed OAuth complete | `POST /social-accounts/mastodon/callback` → `CompleteMastodonConnectForTenant.cs:42` (`:65`) | `MastodonOAuthService.cs:210-287`: state find/consume `:297-329`, mismatch check `:331-360`, limit read `:281`, store `:580-625` | `ExchangeCodeAsync`, `VerifyCredentialsAsync`, `GetInstanceLimitsAsync` (`MastodonSocialAdapter.Client.cs:48,73,86`) | `oauth_state` consumed, `social_accounts` upsert + `capability_overrides` |
| 5 | Discord webhook connect | `POST /social-accounts/discord-webhook` → `ConnectDiscordWebhookForTenant.cs:51` (`:88`) | `Providers/Discord/DiscordWebhookConnectService.cs:53-120`: parse `:59`, verify `:64`, store `:100-118` | `DiscordWebhookClient.VerifyAsync` at `DiscordWebhookClient.cs:34-63` | `social_accounts` upsert |
| 6 | Disconnect (all networks) | `POST /social-accounts/{id}/disconnect` → `DisconnectSocialAccountForTenant.cs:15` | handler: prepare revoke `:47`, `SocialAccountService.DisconnectForTenantAsync` `:49` (`:463-488`), pause rows `:64-77`, revoke `:79` (`MastodonOAuthService.cs:362-416`) | `IMastodonClient.RevokeAsync` (Mastodon/Pixelfed only; Bluesky and Discord do nothing) | `social_accounts` status + empty secret, `publications` paused |
| 7 | Session open for publishing | publish job `_OpenSessionAsync` (`Modules/Publishing/Jobs/PublishPublicationJobHandler.cs:294-329`, call `:90`, port call `:300`) | `ISocialSessionProvider` (`Services/ISocialSessionProvider.cs:12`) → `RoutingSocialSessionAdapter.cs:15` → per network | Bluesky only: `IBlueskyClient.CreateSessionAsync` (`BlueskySessionAdapter.cs:73`) | **Bluesky session adapter also writes** `social_accounts` `NeedsReconnect`/`LastError` at `BlueskySessionAdapter.cs:96-105` |
| 8 | Daily limits refresh | system job `mastodon-instance-limits-refresh` → `Jobs/MastodonInstanceLimitsRefreshHandler.cs:25` | job body `:47-130`, one request per `(provider, host)` at `:78` | `IMastodonClient.GetInstanceLimitsAsync` | `social_accounts.capability_overrides` |
| 9 | Aggregator key (reference) | `PUT /aggregators/{kind}/connection` | `Modules/Aggregators/Services/AggregatorConnectionService.cs:78` (`SaveAsync`; the field is `:43`) | `IAggregatorAdapter.CheckKeyAsync` (`Modules/Aggregators/Ports/IAggregatorAdapter.cs:24`, `ZernioAggregatorAdapter.cs:9`) | `aggregator_connections` |

Wiring: `Lib/ServiceRegistration.cs:201-205` (session adapters + routing seam),
`:330-333` (`AddSocialAdapter` + registry + startup check), `:345-353`
(`PUBLISHING_FAKE_PROVIDER` fakes), `:225` (aggregator adapter).
`Adapters/SocialAdapterServiceCollectionExtensions.cs:8` registers one singleton per
adapter and forwards every interface to it; `Adapters/SocialAdapterRegistry.cs:10` indexes
`ISocialPublisher` by `Networks`; `Lib/Architecture/SocialAdapterArchitecture.Spec.cs:20`
forbids any other constructor from taking the publisher port.

### 1.2 The same need, three shapes

- **Bluesky connect lives in the list/settings service.** `SocialAccountService` is the
  read service (find, project attachments, visibility) and also the Bluesky connect,
  reconnect and disconnect implementation, with `IBlueskyClient` injected directly
  (`SocialAccountService.cs:177`).
- **Mastodon connect is a 638-line flow class in `Providers/`.** `MastodonOAuthService`
  owns the network calls, the OAuth state table, the per-tenant quota and its reservation
  race, the credential encryption, the account upsert and the reconnect-mismatch rule.
- **Discord connect is a second flow class, next to a bespoke HTTP client.**
  `DiscordWebhookConnectService` injects `DiscordWebhookClient`; both live in
  `Providers/Discord/`, and a third Discord class publishes (`DiscordWebhookSocialAdapter`)
  while a fourth opens its session (`DiscordWebhookSessionAdapter`).
- **Session open is a fourth shape.** The job calls a port whose per-network
  implementations read the database and decrypt the credential themselves; the Bluesky
  one also writes the account status.

### 1.3 What this violates

1. **Business code calls a network client.** `SocialAccountService` →
   `IBlueskyClient` (`:350`, `:437`), and
   `MastodonInstanceLimitsRefreshHandler` → `IMastodonClient` (`:78`). This is the same
   defect #2528 fixed on the publish side: callers must know only the service.
2. **One network, several classes that talk to it.** Mastodon has
   `MastodonSocialAdapter` + `MastodonOAuthService` + `MastodonSessionAdapter` +
   `IMastodonClient`. Discord has `DiscordWebhookClient` + `DiscordWebhookConnectService`
   + `DiscordWebhookSessionAdapter` + `DiscordWebhookSocialAdapter`. Bluesky has
   `BlueskySocialAdapter` + `BlueskySessionAdapter` + `IBlueskyClient`. The rule says the
   API's URLs, errors and token shapes must be known in one place.
3. **Business policy in an adapter.** `BlueskySessionAdapter` writes
   `NeedsReconnect` + `LastError` (`:96-105`) while the job also flips the account
   (`PublishPublicationJobHandler.cs:923-943`). Two writers, one rule.
4. **Ports without the rule's discipline.** `IMastodonClient` (`IMastodonClient.cs:12`)
   and `IBlueskyClient` (`IBlueskyClient.cs:75`) are de-facto ports with one or six
   methods, implemented by an adapter under the adapter's name, and injected into
   business classes. Their result unions (`MastodonResult<T>`, `BlueskySessionResult`,
   `DiscordVerifyResult`, `StartMastodonConnectResult`, …) are per-network, so every
   caller switches on a network-specific type.
5. **A class that cannot exist in production.** `UnimplementedSocialSessionAdapter`
   (`Infrastructure/Jobs/UnimplementedSocialSessionAdapter.cs:12`) is registered with
   `TryAddScoped` *after* the real adapter (`JobsServiceRegistration.cs:112`), so it is
   unreachable in every real role; only its own spec
   (`UnimplementedSocialSessionAdapter.Spec.cs:27`) resolves it.
6. **No connect fake for e2e.** `PUBLISHING_FAKE_PROVIDER` swaps `ISocialPublisher` and
   the Bluesky session (`ServiceRegistration.cs:345-353`), but no connector, so the e2e
   stack can only connect through real network clients.

The guide's "Moving to the rule" section
([`docs/guides/ports-and-adapters.md`](../guides/ports-and-adapters.md)) says nothing is
pending; that is true for publishing only, and its social row covers publish alone. The
row is updated when the migration completes (PR 10).

---

## 2. Target

### 2.1 Ports

Ports stay next to `ISocialPublisher` in `Modules/SocialAccounts/Adapters/`. "One need"
means one call site group; the two connector shapes are separate because a one-shot
credential and a browser round trip cannot share a method without one of them faking a
step the network does not have.

**One-shot credential connect** (Bluesky app password, Discord webhook):

```csharp
public interface ISocialConnector {
	IReadOnlySet<SocialProvider> Networks { get; }
	Task<ConnectResult> ConnectAsync(ConnectRequest request, CancellationToken cancellationToken);
}

public abstract record ConnectRequest {
	// Secret is the app password; ToString/_PrintMembers render it [REDACTED].
	public sealed record AppPassword(SocialProvider Provider, string Identifier, string Secret) : ConnectRequest;
	// Url is the Discord webhook URL, whose path carries the webhook token: redacted too.
	public sealed record WebhookUrl(SocialProvider Provider, string Url) : ConnectRequest;
}

public abstract record ConnectResult {
	public sealed record Connected(SocialIdentity Identity, SocialCredential Credential) : ConnectResult;
	public sealed record Refused(string Cause) : ConnectResult;
	public sealed record Unreachable(string Cause) : ConnectResult;
}
```

**Two-step OAuth connect** (Mastodon/Pixelfed today; Facebook, Instagram, LinkedIn, X later):

```csharp
public interface ISocialOAuthConnector {
	IReadOnlySet<SocialProvider> Networks { get; }
	Task<OAuthBeginResult> BeginAsync(OAuthBeginRequest request, CancellationToken cancellationToken);
	Task<OAuthCompleteResult> CompleteAsync(OAuthCompleteRequest request, CancellationToken cancellationToken);
}

// ClientSecret is a secret; ToString/_PrintMembers render it [REDACTED].
public sealed record OAuthClientRegistration(string ClientId, string ClientSecret);

public sealed record OAuthBeginRequest(
	SocialProvider Provider, string Host, string RedirectUri, string Scopes,
	OAuthClientRegistration? KnownClient);

public abstract record OAuthBeginResult {
	// NewClient is null when KnownClient was reused; CodeVerifier is null when the
	// instance does not advertise PKCE. Both are write-only from the service's view.
	// CodeVerifier and the nested NewClient's ClientSecret are redacted when printed.
	public sealed record Ready(string AuthorizeUrl, string? CodeVerifier, OAuthClientRegistration? NewClient) : OAuthBeginResult;
	public sealed record Refused(string Cause) : OAuthBeginResult;
	public sealed record Unreachable(string Cause) : OAuthBeginResult;
}

public sealed record OAuthCompleteRequest(
	SocialProvider Provider, string Host, OAuthClientRegistration Client,
	string RedirectUri, string Code, string? CodeVerifier);

public abstract record OAuthCompleteResult {
	// AccessToken is a secret and is redacted when printed, like Client/CodeVerifier
	// on the request side.
	public sealed record Connected(
		SocialIdentity Identity, string AccessToken, string? CapabilityOverrides) : OAuthCompleteResult;
	public sealed record Refused(string Cause) : OAuthCompleteResult;
	public sealed record Unreachable(string Cause) : OAuthCompleteResult;
}
```

**Optional teardown and refresh** (a network that only publishes implements neither; the
registry returns `null`, it never throws "not supported"):

```csharp
public interface ISocialTokenRevoker {
	IReadOnlySet<SocialProvider> Networks { get; }
	Task RevokeAsync(RevokeRequest request, CancellationToken cancellationToken);
}

// AccessToken and the nested Client's ClientSecret are redacted when printed.
public sealed record RevokeRequest(
	SocialProvider Provider, string Host, OAuthClientRegistration? Client, string AccessToken);

public interface ISocialAccountRefresher {
	IReadOnlySet<SocialProvider> Networks { get; }
	Task<RefreshResult> RefreshAsync(RefreshRequest request, CancellationToken cancellationToken);
}

public sealed record RefreshRequest(SocialProvider Provider, string Host);

public abstract record RefreshResult {
	public sealed record Advertised(string CapabilityOverrides) : RefreshResult;
	public sealed record NothingUsable() : RefreshResult;
	public sealed record Unreachable(string Cause) : RefreshResult;
}
```

**Session open** stays a separate port because it is called per publication, not per
connection; folding it into `ISocialConnector` would make every publish pay a
connect-shaped contract. What changes is its shape: the account id goes away, the service
does the lookup, and the adapter receives the stored blob and unprotects it itself.

```csharp
public interface ISocialSessionProvider {
	IReadOnlySet<SocialProvider> Networks { get; }
	Task<SocialSessionResult> OpenAsync(SessionRequest request, CancellationToken cancellationToken);
}

// ProtectedCredentials is the encrypted blob as stored; it is not a cleartext secret.
public sealed record SessionRequest(
	SocialProvider Provider, string ExternalAccountId, string DisplayHandle,
	string ProtectedCredentials);
```

`SocialIdentity(string ExternalAccountId, string DisplayHandle)` and
`SocialCredential(string Secret, string? Host, string? GuildId)` are neutral records.
**Every record in the port surface that carries a secret overrides
`ToString`/`_PrintMembers` and prints `[REDACTED]`:** `SocialCredential.Secret`,
`ConnectRequest.AppPassword.Secret`, `ConnectRequest.WebhookUrl.Url` (the Discord
webhook token rides in the path), `OAuthClientRegistration.ClientSecret`,
`OAuthCompleteRequest.Code`/`CodeVerifier`, `OAuthBeginResult.Ready.CodeVerifier`,
`OAuthCompleteResult.Connected.AccessToken`, and `RevokeRequest.AccessToken`. A record
that only nests a secret-bearing record (`OAuthBeginRequest.KnownClient`,
`OAuthCompleteRequest.Client`, `RevokeRequest.Client`, `ConnectResult.Connected.Credential`)
is safe because the nested record's own `ToString` redacts; the redaction spec pins both
the nested and the composing rendering. `SocialSessionSecretRedaction.Spec.cs:13-66`
grows one test per record in PR 1. These records are never serialised, never logged,
never stored in cleartext.

For Mastodon and Discord the session method makes no HTTP call: it unprotects the stored
blob with its network helper (`MastodonCredentials.Unprotect`,
`DiscordWebhookCredentials.Unprotect`, raw app password for Bluesky) and translates it into
the session shape (instance base URL, Discord channel-link prefix). The provider-specific
unprotect lives in the adapter, not the service. It still lives on the network adapter so
one class owns every network-specific shape.

### 2.2 Services

**`SocialAccountConnectionService`** (`Modules/SocialAccounts/Services/`,
`[Service(ServiceLifetime.Scoped)]` with `ISocialAccountConnectionService`). The only
entry point of the connect/reconnect/disconnect handlers. Dependencies: `AppDbContext`,
`ICredentialProtector`, `ISocialAdapterRegistry`, plus configuration (`FRONT_URL` for the
OAuth redirect URI). It does, in one place:

- the provider-enabled check at the callback step, through the same
  `Func<SocialProvider, bool>` the handler passes today (the handler keeps its fast
  pre-check, because `IProviderAvailability` is a service);
- the per-tenant new-host quota and its reservation race (Mastodon/Pixelfed);
- the `oauth_state` lifetime, single use and PKCE verifier storage;
- identity dedupe on `(tenant, provider, external_account_id)` and the reconnect-mismatch
  rule;
- `Protect` of every stored credential and the `CapabilityOverrides` write; `Unprotect` of
  an OAuth app registration's client secret (the session credential is unprotected by its
  adapter, §2.1);
- `Status = Active`, `LastError = null`, `LastSuccessAt`;
- disconnect in this order: **capture** the revoke material (host, client id/secret, access
  token) while the secret still exists, erase the secret and set `Status = Revoked`, save,
  then call the revoker best effort with the captured value.

It returns the typed results the handlers already map (`ConnectSocialAccountResult`,
`ReconnectSocialAccountResult`, `DisconnectSocialAccountResult`,
`StartMastodonConnectResult`, `CompleteMastodonConnectResult`,
`ConnectDiscordWebhookResult`). Keeping those unions — instead of exposing the port's
`ConnectResult` — is what keeps the HTTP contract and the front unchanged. The three result
unions move into `SocialAccountConnectionService.cs`, next to the service, in the PR that
removes their last use: `ConnectDiscordWebhookResult` in PR 5,
`StartMastodonConnectResult` in PR 6 and `CompleteMastodonConnectResult` in PR 7 (the
declaring files themselves die in PR 10).

Audit logging and publication pause/resume stay in the handlers: they depend on
`IAuditLogService`, `IPublicationQueueService` and `IPublicationStatusTransitionService`,
which are services, and a service must not depend on another service. That is the
existing split (`CompleteMastodonConnectForTenant.cs:118-132`,
`ConnectDiscordWebhookForTenant.cs:137-151`,
`DisconnectSocialAccountForTenant.cs:64-93`) and this design does not move it.

**`SocialSessionService`** (`Modules/SocialAccounts/Services/`,
`[Service(ServiceLifetime.Scoped)]`). The publish job injects `ISocialSessionService`
instead of `ISocialSessionProvider`. It has two entry points:

```csharp
Task<SocialSessionResult> OpenAsync(Guid accountId, CancellationToken cancellationToken);
// Added in PR 11, with the DeliveryRoute columns (Zernio slice 2): the two reconcile
// sites pass each publication's own route snapshot.
Task<SocialSessionResult> OpenForRouteAsync(Guid accountId, DeliveryRoute route, CancellationToken cancellationToken);
```

Steps, in this order (the route decides before any credential is read). Steps 1–2's route
fields arrive with the Zernio `DeliveryRoute` columns (slice 2); PR 3 implements the native
path only and PR 11 adds the route branch and `OpenForRouteAsync`.

1. Load the account's provider, `DeliveryRoute`, `ExternalAccountId`, `DisplayHandle`,
   protected blob and `AggregatorAccountId`. Missing row →
   `AccountFailure("social account not found")`, exactly as today.
2. Resolve the route: the `route` argument when `OpenForRouteAsync` was called, otherwise
   the account's current `DeliveryRoute`.
3. `Aggregator` → return the identity-only `SocialSession(
   Did: aggregatorAccountId, Handle: displayHandle, AccessJwt: "", PdsHost: "")` from the
   retained `aggregator_account_id` (Zernio spec). No credential read, no adapter call;
   a null `aggregator_account_id` is an `AccountFailure` naming the route.
4. `Native` → `registry.Session(provider)`; `null` → `AccountFailure(
   $"no session provider is registered for network '{provider}'")`, the exact text
   `RoutingSocialSessionAdapter.Spec.cs:30-54` pins today. Otherwise call
   `OpenAsync(new SessionRequest(provider, externalAccountId, displayHandle, protectedBlob))`;
   the adapter unprotects and answers `AccountFailure("no usable stored credential")`
   (same text as today) or `Transient`.
5. On an adapter `AccountFailure`, flip `NeedsReconnect` + `LastError` **only when
   `account.Status != SocialAccountStatus.Revoked`** (the same guard as
   `PublishPublicationJobHandler.cs:932-935`); a disconnect racing a publish must not
   revive the account.

The job keeps its own guarded flip as an idempotent safety net. Because the service never
switches on the provider, a new network adds an adapter without editing it.

**`SocialAccountLimitsService`** (`Modules/SocialAccounts/Services/`). One method,
`RefreshAsync`, used by `MastodonInstanceLimitsRefreshHandler`; it keeps the
`(provider, host)` grouping, the "keep last known limits" rule and the save-per-server
loop. Same dependencies as the connection service, no service-to-service call.

**`SocialAdapterRegistry`** growth. One accessor per port, built once at startup:

```csharp
ISocialPublisher Publisher(SocialProvider network);            // existing
ISocialConnector Connector(SocialProvider network);
ISocialOAuthConnector OAuthConnector(SocialProvider network);
ISocialSessionProvider? Session(SocialProvider network);       // null = no session provider
ISocialTokenRevoker? Revoker(SocialProvider network);          // null = the network cannot revoke
ISocialAccountRefresher? Refresher(SocialProvider network);    // null = the network has no limits
```

`Publisher`, `Connector` and `OAuthConnector` throw `UnsupportedNetworkException` when the
network is not served, because those calls only happen after the network was selected.
`Session`, `Revoker` and `Refresher` return `null` so the service asks "does this network
have this ability?" without an exception: `SocialSessionService` turns a null `Session`
into the today-compatible `AccountFailure` rather than throwing, so a corrupted
`social_provider` row (enum 99) still pauses the publication with a cause instead of
crashing the job. A duplicate claim on the same port and network still fails in the
constructor, so boot fails, not the first request; a port that no adapter claims is
valid, so PR 1 can land the accessors before any connector exists.

### 2.3 Adapter matrix

| Adapter (one per network) | Publisher (existing) | Connector | OAuth | Revoker | Refresher | Session | Absorbs |
|---|---|---|---|---|---|---|---|
| `MastodonSocialAdapter` (Mastodon + Pixelfed) | yes | — | yes | yes | yes | yes | `MastodonOAuthService` network calls, `MastodonSessionAdapter`, `IMastodonClient` |
| `BlueskySocialAdapter` | yes | yes (app password) | — | — | — | yes | `BlueskySessionAdapter`, `IBlueskyClient` |
| `DiscordWebhookSocialAdapter` | yes | yes (webhook URL) | — | — | — | yes | `DiscordWebhookClient`, `DiscordWebhookConnectService`, `DiscordWebhookSessionAdapter` |

The adapter only translates: it receives the input/stored blob, calls the network or
unprotects, and classifies the outcome (refused / unreachable / connected) into the port's
neutral result. It holds no `DbContext`, no quota, no status rule, no policy. It may take
`ICredentialProtector` for the session unprotect (§2.1). The existing
`DiscordWebhookUrl`, `MastodonCredentials`, `DiscordWebhookCredentials`,
`MastodonHostGuard` and `CapabilityOverridesFactory` stay where they are; the host guard
and the quota are called by the service, the URL/credential parsers are shared helpers.

### 2.4 Wiring and the architecture guard

- `ServiceRegistration.cs` keeps three `AddSocialAdapter<T>` lines. Because
  `AddSocialAdapter` forwards every implemented interface to the same singleton, the
  registry sees the same instance in each `IEnumerable<port>`.
- `SocialAdapterRegistryStartup` still resolves the registry at boot, so every port table
  is built once and a duplicate `(port, network)` fails the boot. It checks duplicates
  only: a port no adapter claims is valid, and the accessor's null/throw covers it at call
  time (PR 1 relies on this).
- `SocialAdapterArchitecture.Spec.cs` is extended to the new port types (bare, array,
  `IEnumerable<>`, `IReadOnlyList<>`, `ICollection<>`, `IList<>`, and so on): only
  `SocialAdapterRegistry` and `SocialAdapterServiceCollectionExtensions` may take them. The
  new services take `ISocialAdapterRegistry`, never a port.
- `Lib/DI/ServiceAttributeRegistration.Spec.cs` gains the new `[Service]` classes.

### 2.5 Tests and e2e fakes

- Unit specs replace the bespoke client fakes (`FakeMastodonClient`,
  `FakeBlueskyClient`, `FakeDiscordWebhookServer`) with one **memory adapter per port**:
  a fake connector records the request and returns a scripted `ConnectResult`, a fake
  session provider returns a scripted `SocialSessionResult`. Assertions move to what the
  port received, never to an HTTP handler spy.
- E2E: keep the single `PUBLISHING_FAKE_PROVIDER` switch, but the fakes become one per
  network implementing every port the network serves:
  `FakeBlueskySocialAdapter`, `FakeMastodonSocialAdapter`, `FakeDiscordSocialAdapter`.
  This removes the current split where `FakeBlueskyPublishAdapter` also claims Discord
  (`Modules/Publishing/Providers/Fakes/FakeBlueskyPublishAdapter.cs:33-35`). Connect,
  publish and session then run through the same registry, so an e2e connect is a
  service → registry → fake path with no real network.

### 2.6 What does not change

- The HTTP routes, bodies, status codes, problem keys and permission checks of
  `SocialAccountEndpointsForTenant.cs:19-133` stay identical; the front needs no change.
- The `publications` pause-on-disconnect / resume-on-reconnect rules stay in the handlers
  and in `ReconnectSocialAccountForTenant.ResumeQueueAsync` (`:154-193`).
- The aggregator key flow already follows the rule and is untouched.

### 2.7 Aggregated accounts (Zernio spec)

The Zernio spec predates #2528 and uses `IPublishProvider` / `RoutingPublishProvider`
names; the model maps onto today's `ISocialPublisher` / `SocialAdapterRegistry`. Its
account-side constraints for this design:

1. **Import is not a connector, and not a connection-service method.** An aggregated
   account is created by "save the organisation key" (`IAggregatorAdapter.CheckKeyAsync`,
   already shipped) and "import these accounts" (`IAggregatorAdapter.ListAccountsAsync`,
   slice 2/3). The adapter talks to Zernio, not to Facebook, so forcing import through
   `ISocialConnector` would give one class two APIs and break the one-adapter-per-API rule.
   The import lives in the Aggregators module (the Zernio spec puts it there): an
   `AggregatorImportService` (or `AggregatorConnectionService.ImportAsync`) that reaches
   the key through an `IAggregatorKeyStore` port. `SocialAccountConnectionService` keeps
   native credentials only; a service cannot depend on a service and must not duplicate
   the key decryption.
2. **`ISocialConnector` stays native.** `ISocialConnector` means "the user handed us a
   credential for this platform's own API". A re-import or a "re-sync from Zernio" is the
   aggregator service's job.
3. **Session branch is explicit and comes first.** The account's `DeliveryRoute` is
   resolved before any credential read (§2.2). For `Aggregator`,
   `SocialSessionService.OpenForRouteAsync(accountId, route)` returns the identity-only
   `SocialSession` from the retained `aggregator_account_id`, without calling a connector
   or a native adapter, so an imported account that stores no token never reaches the
   "no usable stored credential" branch that would pause it and flip it to
   `NeedsReconnect` (the Zernio N1 bug). There is no fallthrough to Bluesky; an unmapped
   `(provider, route)` is an account failure naming the route. The job calls
   `OpenForRouteAsync` at both reconcile sites, each with its own publication's route
   snapshot; the publish itself uses the account's current route.
4. **Publisher routing needs a route key.** `SocialAdapterRegistry.Publisher(network)`
   cannot serve a native Facebook account and an aggregated Facebook account at once.
   **One trigger:** the publisher lookup becomes `(network, DeliveryRoute)` and
   `ReconcileRequest` dispatches on the publication's route snapshot in the Zernio slice
   that introduces the aggregator publish route (slice 3, `AggregatorPublishProvider` +
   `EnabledAggregatedPlatforms = {Facebook}`) — not "when a native platform is approved".
   Without it, an aggregated Facebook account in that slice has no registry publisher
   entry. "Native approval" only decides the later native-migration flow (a native and an
   aggregated account of the same network coexisting); the connector migration must not
   pre-build any of it.
5. **No aggregate credential.** An aggregated account stores no platform token (empty
   protected value). `ISocialSessionProvider`, `Revoker` and `Refresher` are never
   selected for it, because the route branch returns before the provider lookup.

---

## 3. Migration

Every PR is behaviour-identical: the assertions of the cited specs do not change, only
their fixture/type names — except the PRs that say otherwise and list the moved or
rewritten assertion. "Lines" are added non-test lines, excluding tests, generated files
and lockfiles; deletions are not counted.

### PR 1 — Ports, registry accessors, architecture guard (≈430 lines)

Add `ISocialConnector`, `ISocialOAuthConnector`, `ISocialTokenRevoker`,
`ISocialAccountRefresher` and their records, with the redacted `ToString`/`_PrintMembers`
of §2.1; extend `SocialAdapterRegistry` with the four new accessors whose port shape needs
no session change (`Connector`, `OAuthConnector`, `Revoker`, `Refresher`) and their
duplicate detection; `Session` arrives in PR 3, because today's
`ISocialSessionProvider` has no `Networks` to index. In this PR only
`MastodonSocialAdapter` implements ports, and only the two that are pure delegation to
existing methods: `ISocialTokenRevoker` (`RevokeAsync`) and
`ISocialAccountRefresher` (`GetInstanceLimitsAsync` + `ToCapabilityOverrides`). `ISocialConnector` is deferred to
PR 4 (Bluesky) and PR 5 (Discord) because the connect flow still lives in
`SocialAccountService`/`DiscordWebhookConnectService`; `ISocialOAuthConnector` is deferred
to PR 6/7 because `BeginAsync`/`CompleteAsync` are the `MastodonOAuthService` flow
(`MastodonOAuthService.cs:121-287`), and `MastodonSocialAdapter` has no
`CreateSessionAsync` (only `MastodonSessionAdapter` does). No caller changes, no session
signature change. The startup check needs no change: it detects duplicate claims only, so
an empty connector/OAuth table is valid (PR 1 adds no implementation of those ports).

**Proof:** the existing social and publishing suites pass unchanged;
`SocialAdapterRegistry.Spec.cs:17,25,35,45,58` (Pixelfed→Mastodon, unknown network,
duplicate claim, startup failure, resolve through the port) gain the same cases per new
port, including an empty table for a port with no adapter;
`SocialAdapterArchitecture.Spec.cs:26,54,62,71` gains the new port shapes;
`SocialSessionSecretRedaction.Spec.cs:13-66` gains one redaction test per new record
(including `WebhookUrl.Url`, `ClientSecret`, `CodeVerifier`, `AccessToken`).

### PR 2 — `SocialSessionService` seam (≈90 lines)

Add the service as a pass-through over the existing `ISocialSessionProvider`;
`PublishPublicationJobHandler` injects `ISocialSessionService` instead of the port
(`PublishPublicationJobHandler.cs:31,48`). The service opens exactly what the routing
adapter opened.

**Proof:** `BlueskySessionAdapter.Spec.cs:35,53,80,113,124`,
`MastodonOAuthService.Spec.cs:720,736` and `RoutingSocialSessionAdapter.Spec.cs:30` pass
unchanged. `PublishPublicationJobHandler.Spec.cs` does **not** pass unchanged: the job is
constructed with `ISocialSessionProvider` (`:129-145`) and the scripted
`FakeSocialSessionProvider` (`:2240-2256`) implements that port, so the spec is updated in
this PR: `_NewHandler` takes `ISocialSessionService` and the fake becomes
`FakeSocialSessionService` with an `OpenAsync` method returning the same scripted result.
The assertions stay identical; only the injected type and the fake's name/method change.

### PR 3 — Session purity and registry routing (≈240 lines)

Change `ISocialSessionProvider.OpenAsync` to the `SessionRequest` shape; move the account
load and the `NeedsReconnect` flip (guarded by `Status != Revoked`) into
`SocialSessionService`; move the credential unprotect into the three network adapters;
implement `OpenAsync` on them; delete `BlueskySessionAdapter`, `MastodonSessionAdapter`,
`DiscordWebhookSessionAdapter` and `RoutingSocialSessionAdapter`; the registry gains the
`Session` accessor, indexes the port by `Networks` and returns null for an unserved network. The service
answers `AccountFailure("no session provider is registered for network '…'")` for that
null, so `RoutingSocialSessionAdapter.Spec.cs:30-54` keeps its assertion.

**Proof:** the five `BlueskySessionAdapter.Spec` tests move to
`SocialSessionService.Spec` with the same assertions (opened values, refused→
`NeedsReconnect`, unusable credential, missing account, transient→no flip) plus a
disconnect-racing-a-refusal case pinning `Revoked` is not flipped;
`MastodonOAuthService.Spec.cs:720,736` keep the token/host/handle and unreadable-credential
cases; `RoutingSocialSessionAdapter.Spec.cs:30` becomes a registry case (null `Session` →
the same `AccountFailure`, enum 99 included); `PublishPublicationJobHandler.Spec` keeps its
`FakeSocialSessionService` but goes through the service;
`Lib/DI/ServiceAttributeRegistration.Spec.cs:135,177` lists the new service.

### PR 4 — Bluesky connect/reconnect through the connection service (≈190 lines)

Add `SocialAccountConnectionService` with only the Bluesky methods; move
`ConnectForTenantAsync`/`ReconnectForTenantAsync` out of `SocialAccountService`;
`BlueskySocialAdapter` implements `ISocialConnector` by delegating to
`IBlueskyClient.CreateSessionAsync`, and the service calls
`registry.Connector(SocialProvider.Bluesky).ConnectAsync(new ConnectRequest.AppPassword(...))`
— it keeps dedupe, `Protect` and the status writes. `SocialAccountService` drops
`IBlueskyClient` and `ICredentialProtector`. The two handlers inject the new service;
audit stays in the handlers.

**Proof:** `SocialAccountService.Spec.cs:31,61,83,103,227,263,290` move to
`SocialAccountConnectionService.Spec` with identical assertions;
`SocialAccountRefusal.Spec.cs:36`, `SocialAccountSecretLeak.Spec.cs:38`,
`ProviderDisabled.Spec.cs:86,99` pass unchanged. Two guards move with the code:
`Data/DbContext/RequireTenantScope.Spec.cs:31-36,62-68` drops the
`ICredentialProtector`/`IBlueskyClient` arguments from its `_Social` helper, removes
`ReconnectForTenantAsync` from its list and adds the connection service's Bluesky
methods; `Lib/Architecture/SocialAccountArchitecture.Spec.cs:42-73` enumerates
`SocialAccountConnectionService.cs` (it hardcodes the one file today).

### PR 5 — Discord connect absorbs the client and the flow class (≈230 lines)

Move `DiscordWebhookClient.VerifyAsync` into `DiscordWebhookSocialAdapter`; implement
`ISocialConnector`/`ISocialSessionProvider` on it; add `ConnectDiscordAsync` to the
connection service; `ConnectDiscordWebhookForTenant` calls the service; move
`ConnectDiscordWebhookResult` (`DiscordWebhookConnectService.cs:9-25`) into
`SocialAccountConnectionService.cs`; delete `DiscordWebhookClient` and
`DiscordWebhookConnectService`.

**Proof:** `DiscordWebhookConnectService.Spec.cs:67,88,110,126,142` move to the adapter or
the service with identical assertions (encrypted name-only storage, no URL/token in the
list item, bad URL without a request, nothing stored on refusal, same webhook =
reconnect); `DiscordWebhookReconnect.Spec.cs:57,102` and `DiscordWebhookUrl.Spec` pass
unchanged; the secret-leak spec covers the absorbed path.

### PR 6 — Mastodon/Pixelfed OAuth begin (≈300 lines)

**One owner for each step.** `SocialAccountConnectionService.BeginMastodonAsync` owns the
reservation/quota (`_ReserveAsync`), the state insert and the store of the returned
`NewClient`; the adapter's `BeginAsync` owns `RegisterAppAsync`, the PKCE probe and the
authorize URL. The service hands the adapter the known registration, receives
`NewClient` (null when reused) and stores it encrypted. It never calls `IMastodonClient`.
Delete `MastodonOAuthService.StartAsync` and move `StartMastodonConnectResult`
(`MastodonOAuthService.cs:20-34`) into `SocialAccountConnectionService.cs`.

`StartAsync` is 88 lines (`:121-208`); split it into named private steps (`_ResolveHost`,
`_EnsureReconnectTarget`, `_ResolveClientRegistration`, `_MintStateAsync`,
`_BuildAuthorizeUrl`) so every function added or modified stays at cognitive complexity
≤ 15 (`AGENTS.md`, quality gate; the cap applies to the PR's new bodies, not only to the
old method).

**Proof:** `MastodonOAuthService.Spec.cs:74,86,110,313,339,375,398,426,473,498,531,557,572,601`
(host safety, one registration per host encrypted secret, state hash only, PKCE,
quota/reservation race, window) keep every assertion with a fake `ISocialOAuthConnector`;
`StartMastodonConnectForTenant.Spec.cs` (10 tests),
`ProviderDisabled.Spec.cs:114,129,156` and `MastodonReconnectAndQuota.Spec.cs:118,130`
pass unchanged. Update `docs/guides/social-accounts.md:142` in the same PR: the quota
constants move to `SocialAccountConnectionService`, so the guide names the new owner.

### PR 7 — Mastodon/Pixelfed OAuth complete (≈330 lines)

**One owner for each step.** `CompleteMastodonAsync` owns the state consume, the
reconnect-mismatch rule, the account store and the `CapabilityOverrides` write; the
adapter's `CompleteAsync` does the exchange + credentials verify + limits read and returns
them in `OAuthCompleteResult.Connected`. The service does not read limits itself. Delete
`MastodonOAuthService.CompleteAsync` and move `CompleteMastodonConnectResult`
(`MastodonOAuthService.cs:36-60`) into `SocialAccountConnectionService.cs`.

`CompleteAsync` is 78 lines (`:210-287`); split it into named private steps
(`_ConsumeStateAsync`, `_ResolveClientAsync`, `_ExchangeAndVerifyAsync`,
`_FindReconnectMismatchAsync`, `_StoreAccountAsync`) with the same ≤ 15 cognitive
complexity budget.

**Proof:** `MastodonOAuthService.Spec.cs:122,142,157,171,194,208,221,245,258,288,360,623,653,673`
keep every assertion (replay, foreign/expired state, refusal, limits refresh, Pixelfed
scopes, PKCE verifier, mismatch, normal reconnect); `CompleteMastodonConnectForTenant.Spec`
(10 tests) and `MastodonReconnectAndQuota.Spec.cs:78,102` pass unchanged.

### PR 8 — Disconnect and revoke (≈160 lines)

`SocialAccountConnectionService.DisconnectAsync`, in this order: load the account;
**capture** the `RevokeRequest` material (provider, host, the app registration's
client id/secret, access token) while the secret still exists — the same work
`PrepareRevocationAsync` does today (`MastodonOAuthService.cs:362-396`); erase the secret
and set `Status = Revoked`; save; then call `registry.Revoker(provider)?.RevokeAsync(...)`
with the captured request, **best effort inside the service**: a 5 s linked CTS plus
swallowing the timeout/`HttpRequestException`, exactly as `RevokeBestEffortAsync` does
today (`:402-416`). The adapter's `RevokeAsync` does no timeout of its own. Delete
`MastodonOAuthService.PrepareRevocationAsync` and `RevokeBestEffortAsync`.

**Proof:** `SocialAccountService.Spec.cs:151,176`,
`SocialAccountDisconnectProof.Spec.cs:35`,
`SocialAccountPublicationLifecycle.Spec.cs:88` keep every assertion (revoke then reject
reconnect, tenant isolation, every non-terminal row paused).
Also update `docs/guides/social-accounts.md:106` (already corrected in this record's
change) to name the capture→erase→revoke order and the new service, before PR 10 deletes
the class the guide names.
`Data/DbContext/RequireTenantScope.Spec.cs:62-68` removes
`DisconnectForTenantAsync` from its list and adds `SocialAccountConnectionService.DisconnectAsync`.
`MastodonOAuthService.Spec.cs:691-703,707-718` are **rewritten** against
`SocialAccountConnectionService.DisconnectAsync` with the same two facts: (a) the revoke
still carries the host/client secret/token after the local secret was erased (the material
was captured first), and (b) a dead instance never fails the disconnect. The literal
"local disconnect erases FIRST, prepared revoke still works" flow
(`MastodonOAuthService.Spec.cs:696-703`) becomes "the service captures, erases, then
revokes"; its assertion set is unchanged.

### PR 9 — Daily limits refresh through a service (≈120 lines)

Add `SocialAccountLimitsService.RefreshAsync`; `MastodonInstanceLimitsRefreshHandler`
calls it instead of `IMastodonClient`.

**Proof:** `MastodonInstanceLimitsRefreshHandler.Spec.cs:127,151,173,198,216,236,252,266`
keep every assertion (one request per server, keep last known, live accounts only,
per-network identity, one server failing, all failing, idempotent re-run).

### PR 10 — Delete the transitional surfaces, consolidate fakes, update the guide (≈180 lines)

Each remaining deletion happens here, once, in the PR that removes its last use:
`MastodonOAuthService` (the class, after PR 6/7/8 removed its members), `IMastodonClient`,
`IBlueskyClient`, `UnimplementedSocialSessionAdapter`
(`apps/api/Infrastructure/Jobs/UnimplementedSocialSessionAdapter.cs`, its spec and the
worker `TryAddScoped` fallback at `JobsServiceRegistration.cs:112`). The session adapters
and `RoutingSocialSessionAdapter` died in PR 3; `DiscordWebhookClient` and
`DiscordWebhookConnectService` died in PR 5 — this PR does not list them again. Replace the
e2e fakes with one per network implementing every port. Update the "Social networks (API)"
row of [`docs/guides/ports-and-adapters.md`](../guides/ports-and-adapters.md) to say
connecting follows the rule too.

**Proof:** the whole `Modules/SocialAccounts` and `Modules/Publishing` spec suites, the
existing e2e publish suite, and these explicit changes: **before** deleting the
placeholder, add to `AppRoleComposition.Spec` (worker test, `:110-140`) an assertion that
`ISocialSessionService` and `PublishPublicationJobHandler` resolve in the worker graph and
that the resolved service is not the placeholder; then delete
`UnimplementedSocialSessionAdapter.Spec.cs` (its two assertions move to that worker case —
it is the only test proving a worker session provider resolves). No other assertion
changes.

### PR 11 — Aggregated route (later, with Zernio slice 2/3; not part of this migration)

Add the import to the Aggregators module (`AggregatorImportService` or
`AggregatorConnectionService.ImportAsync`, behind `IAggregatorKeyStore`, calling
`IAggregatorAdapter.ListAccountsAsync`) — not to `SocialAccountConnectionService`. Add the
explicit `Aggregator` session branch and `OpenForRouteAsync(accountId, route)`, used at
both reconcile sites with each publication's snapshot. Add the `(network, DeliveryRoute)`
publisher key in the same Zernio slice that introduces the aggregator publish route
(slice 3: `AggregatorPublishProvider` + `EnabledAggregatedPlatforms = {Facebook}`), not
when a native platform is approved. The four connect ports do not change.

**Proof:** the Zernio spec's slice tests (import idempotence, re-sync recovery, route
flip, session branch, reconcile by snapshot) plus a route-flip case proving an ambiguous
publication is reconciled through its own snapshot, not the account's current route.

---

## 4. Risks and open questions

| # | Question / risk | Recommended answer |
|---|---|---|
| 1 | Is one `ISocialConnector` enough instead of the four connect ports? | No: a one-shot credential and an OAuth browser round trip have different call sites; one method would make Bluesky/Discord fake a "begin" step. Keep the split. |
| 2 | Does `ISocialSessionProvider` belong in this design at all? | Yes: it is a fourth call path and the job calls it directly today; keep it as a separate port, not folded into the connector. |
| 3 | Can the connection service own audit logging and queue pause/resume? | No: they are services and services must not depend on services. Keep them in the handlers, as today. |
| 4 | Who owns the `NeedsReconnect` flip? | `SocialSessionService` (business), guarded by `Status != Revoked` so a disconnect racing a publish is never undone; the job's guarded flip stays as an idempotent safety net; remove the unguarded one from `BlueskySessionAdapter`. |
| 5 | Six registry accessors is a lot; should it be one generic `Port<T>`? | Keep six explicit accessors; generics hide the duplicate-network rule and the nullability of optional ports. |
| 6 | May two adapters claim the same network for different ports? | Yes, one per port (a network may publish and not revoke); two for the same port still fails at boot. |
| 7 | Does an aggregated account implement `ISocialConnector`? | No: import is `IAggregatorAdapter.ListAccountsAsync`; the connector means the platform's own API. |
| 8 | When does the publisher registry learn the delivery route? | In the Zernio slice that introduces the aggregator publish route (slice 3, `AggregatorPublishProvider`, `EnabledAggregatedPlatforms = {Facebook}`), in a publish-side PR; not "when a native platform is approved". The connector migration must not pre-build it. |
| 9 | Is an identity-only `SocialSession` acceptable for aggregated accounts? | Yes, per the Zernio spec; `SocialSessionService.OpenForRouteAsync` branches on the route before any credential read, builds it from the retained `aggregator_account_id` and never calls a connector. |
| 10 | Can `UnimplementedSocialSessionAdapter` be deleted? | Yes, but not before the worker graph proves it: the real worker builder registers the real port first, yet the placeholder's own spec builds a partial worker composition and is the only test that pins worker resolution. PR 10 adds the `AppRoleComposition.Spec` worker assertion for `ISocialSessionService`/the handler, then deletes the placeholder, its spec and the `TryAddScoped`. |
| 11 | Keep one `PUBLISHING_FAKE_PROVIDER` switch for connect and publish? | Yes: the fakes implement every port of their network, so one switch covers connect, session and publish. |
| 12 | Does the front change? | No: same routes, bodies and problem keys; only the API internals move. |
| 13 | The per-network result unions disappear from the ports; do we lose causes? | No: `Refused`/`Unreachable` keep the sanitised cause; provider policy outcomes (`QuotaExceeded`, `AccountMismatch`, `InvalidInstance`) stay service results. |
| 14 | Should `MastodonHostGuard` move into the adapter? | Keep it a shared pure helper called by the service; it validates user input before any network call and is also used by the handler tests. |
| 15 | Which guards must cover the new service files? | Both, and they are different guards. `Lib/Architecture/SocialAccountArchitecture.Spec.cs:42-73` hardcodes one path (`SocialAccountService.cs`) and checks `tenantId` use: enumerate `SocialAccountConnectionService.cs` there. The ambient-scope guard is `Data/DbContext/RequireTenantScope.Spec.cs:31-73`: it constructs `SocialAccountService` with `ICredentialProtector`/`IBlueskyClient` (`:31-36`) and lists its methods (`:62-68`), so PR 4/8 update that helper constructor (drop both), remove `ReconnectForTenantAsync`/`DisconnectForTenantAsync` from the list and add the new service's tenant methods. Red/green proof in the PR that creates each service. |
| 16 | The OAuth start PR is the riskiest (quota reservation race). Split it? | Keep it one PR but land it behind the existing spec suite first; if the diff exceeds 600 lines, split into "service seam pass-through" + "move the logic". |
