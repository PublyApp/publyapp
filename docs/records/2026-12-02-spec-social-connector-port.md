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
   and decrypts the account; the adapters get a credential and only translate.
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
| 1 | Bluesky connect | `POST /social-accounts/connect` → `Handlers/Tenant/CreateSocialAccountForTenant.cs:63` (`:93` calls the service) | `Services/SocialAccountService.cs:344-406` | `IBlueskyClient.CreateSessionAsync` at `:349` | `social_accounts` (protect at `:379`, insert `:400-405`) |
| 2 | Bluesky reconnect | `POST /social-accounts/{id}/reconnect` → `ReconnectSocialAccountForTenant.cs:43` (`:82`) | `SocialAccountService.cs:408-462`: provider guard `:437`, session `:445`, protect `:451` | same client | `social_accounts` update |
| 3 | Mastodon/Pixelfed OAuth start | `POST /social-accounts/mastodon/start` → `StartMastodonConnectForTenant.cs:61` (`:88`) | `Providers/Mastodon/MastodonOAuthService.cs:121-208`: host guard `:128`, app lookup/registration `:150` → `:418-511`, PKCE probe `:174`, state insert `:178-189`, URL build `:202-207` | `IMastodonClient.RegisterAppAsync`, `SupportsPkceAsync` (implemented by `MastodonSocialAdapter.Client.cs:18,37`) | `oauth_state`, `oauth_app_registrations` (reservation row) |
| 4 | Mastodon/Pixelfed OAuth complete | `POST /social-accounts/mastodon/callback` → `CompleteMastodonConnectForTenant.cs:42` (`:65`) | `MastodonOAuthService.cs:210-287`: state find/consume `:297-329`, mismatch check `:331-360`, limit read `:283`, store `:580-625` | `ExchangeCodeAsync`, `VerifyCredentialsAsync`, `GetInstanceLimitsAsync` (`MastodonSocialAdapter.Client.cs:48,73,86`) | `oauth_state` consumed, `social_accounts` upsert + `capability_overrides` |
| 5 | Discord webhook connect | `POST /social-accounts/discord-webhook` → `ConnectDiscordWebhookForTenant.cs:51` (`:88`) | `Providers/Discord/DiscordWebhookConnectService.cs:53-120`: parse `:59`, verify `:64`, store `:100-118` | `DiscordWebhookClient.VerifyAsync` at `DiscordWebhookClient.cs:34-63` | `social_accounts` upsert |
| 6 | Disconnect (all networks) | `POST /social-accounts/{id}/disconnect` → `DisconnectSocialAccountForTenant.cs:15` | handler: prepare revoke `:47`, `SocialAccountService.DisconnectForTenantAsync` `:49` (`:463-488`), pause rows `:64-77`, revoke `:79` (`MastodonOAuthService.cs:362-416`) | `IMastodonClient.RevokeAsync` (Mastodon/Pixelfed only; Bluesky and Discord do nothing) | `social_accounts` status + empty secret, `publications` paused |
| 7 | Session open for publishing | publish job `_OpenSessionAsync` (`Modules/Publishing/Jobs/PublishPublicationJobHandler.cs:294-329`, call `:90`, port call `:300`) | `ISocialSessionProvider` (`Services/ISocialSessionProvider.cs:12`) → `RoutingSocialSessionAdapter.cs:15` → per network | Bluesky only: `IBlueskyClient.CreateSessionAsync` (`BlueskySessionAdapter.cs:73`) | **Bluesky session adapter also writes** `social_accounts` `NeedsReconnect`/`LastError` at `BlueskySessionAdapter.cs:96-105` |
| 8 | Daily limits refresh | system job `mastodon-instance-limits-refresh` → `Jobs/MastodonInstanceLimitsRefreshHandler.cs:25` | job body `:47-130`, one request per `(provider, host)` at `:78` | `IMastodonClient.GetInstanceLimitsAsync` | `social_accounts.capability_overrides` |
| 9 | Aggregator key (reference) | `PUT /aggregators/{kind}/connection` | `Modules/Aggregators/Services/AggregatorConnectionService.cs:43` | `IAggregatorAdapter.CheckKeyAsync` (`Modules/Aggregators/Ports/IAggregatorAdapter.cs:24`, `ZernioAggregatorAdapter.cs:9`) | `aggregator_connections` |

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
   `IBlueskyClient` (`:349`, `:445`), and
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
first PR that lands a connect port updates that row.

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
	public sealed record AppPassword(SocialProvider Provider, string Identifier, string Secret) : ConnectRequest;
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

public sealed record OAuthClientRegistration(string ClientId, string ClientSecret);

public sealed record OAuthBeginRequest(
	SocialProvider Provider, string Host, string RedirectUri, string Scopes,
	OAuthClientRegistration? KnownClient);

public abstract record OAuthBeginResult {
	// NewClient is null when KnownClient was reused; CodeVerifier is null when the
	// instance does not advertise PKCE. Both are write-only from the service's view.
	public sealed record Ready(string AuthorizeUrl, string? CodeVerifier, OAuthClientRegistration? NewClient) : OAuthBeginResult;
	public sealed record Refused(string Cause) : OAuthBeginResult;
	public sealed record Unreachable(string Cause) : OAuthBeginResult;
}

public sealed record OAuthCompleteRequest(
	SocialProvider Provider, string Host, OAuthClientRegistration Client,
	string RedirectUri, string Code, string? CodeVerifier);

public abstract record OAuthCompleteResult {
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
does the lookup and decryption, and the adapter receives only what the network needs.

```csharp
public interface ISocialSessionProvider {
	IReadOnlySet<SocialProvider> Networks { get; }
	Task<SocialSessionResult> OpenAsync(SessionRequest request, CancellationToken cancellationToken);
}

public sealed record SessionRequest(
	SocialProvider Provider, string ExternalAccountId, string DisplayHandle,
	SocialCredential Credential);
```

`SocialIdentity(string ExternalAccountId, string DisplayHandle)` and
`SocialCredential(string Secret, string? Host, string? GuildId)` are neutral records. Their
`ToString` redacts `Secret`, `ClientSecret`, `CodeVerifier` and `AccessToken` the way
`SocialSession` and `MastodonRevocation` already do. They are never serialised, never
logged, never stored in cleartext.

For Mastodon and Discord the session method makes no HTTP call: it translates the stored
credential into the session shape (instance base URL, Discord channel-link prefix). It
still lives on the network adapter so one class owns every network-specific shape and the
service never switches on a provider to build a session.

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
- `Protect`/`Unprotect` of every stored credential and the `CapabilityOverrides` write;
- `Status = Active`, `LastError = null`, `LastSuccessAt`;
- `Status = Revoked` + secret erase + best-effort revoke on disconnect.

It returns the typed results the handlers already map (`ConnectSocialAccountResult`,
`ReconnectSocialAccountResult`, `DisconnectSocialAccountResult`,
`StartMastodonConnectResult`, `CompleteMastodonConnectResult`,
`ConnectDiscordWebhookResult`). Keeping those unions — instead of exposing the port's
`ConnectResult` — is what keeps the HTTP contract and the front unchanged.

Audit logging and publication pause/resume stay in the handlers: they depend on
`IAuditLogService`, `IPublicationQueueService` and `IPublicationStatusTransitionService`,
which are services, and a service must not depend on another service. That is the
existing split (`CompleteMastodonConnectForTenant.cs:118-132`,
`ConnectDiscordWebhookForTenant.cs:137-151`,
`DisconnectSocialAccountForTenant.cs:64-93`) and this design does not move it.

**`SocialSessionService`** (`Modules/SocialAccounts/Services/`,
`[Service(ServiceLifetime.Scoped)]`). The publish job injects `ISocialSessionService`
instead of `ISocialSessionProvider`. It loads the account, unprotects the credential
through the same per-network helpers the session adapters use today
(`MastodonCredentials.Unprotect`, `DiscordWebhookCredentials.Unprotect`, raw app password
for Bluesky), returns `AccountFailure("social account not found")` /
`AccountFailure("no usable stored credential")` exactly as today, flips
`NeedsReconnect` + `LastError` on an `AccountFailure`, and calls
`registry.Session(provider).OpenAsync(...)`. The job keeps its own flip as an idempotent
safety net.

**`SocialAccountLimitsService`** (`Modules/SocialAccounts/Services/`). One method,
`RefreshAsync`, used by `MastodonInstanceLimitsRefreshHandler`; it keeps the
`(provider, host)` grouping, the "keep last known limits" rule and the save-per-server
loop. Same dependencies as the connection service, no service-to-service call.

**`SocialAdapterRegistry`** growth. One accessor per port, built once at startup:

```csharp
ISocialPublisher Publisher(SocialProvider network);            // existing
ISocialConnector Connector(SocialProvider network);
ISocialOAuthConnector OAuthConnector(SocialProvider network);
ISocialSessionProvider Session(SocialProvider network);
ISocialTokenRevoker? Revoker(SocialProvider network);          // null = the network cannot revoke
ISocialAccountRefresher? Refresher(SocialProvider network);    // null = the network has no limits
```

`Publisher`, `Connector`, `OAuthConnector` and `Session` throw
`UnsupportedNetworkException` when the network is not served, because those calls only
happen after the network was selected. `Revoker` and `Refresher` return `null` so the
service asks "does this network have this ability?" without an exception. A duplicate
claim on the same port and network still fails in the constructor, so boot fails, not the
first request.

### 2.3 Adapter matrix

| Adapter (one per network) | Publisher (existing) | Connector | OAuth | Revoker | Refresher | Session | Absorbs |
|---|---|---|---|---|---|---|---|
| `MastodonSocialAdapter` (Mastodon + Pixelfed) | yes | — | yes | yes | yes | yes | `MastodonOAuthService` network calls, `MastodonSessionAdapter`, `IMastodonClient` |
| `BlueskySocialAdapter` | yes | yes (app password) | — | — | — | yes | `BlueskySessionAdapter`, `IBlueskyClient` |
| `DiscordWebhookSocialAdapter` | yes | yes (webhook URL) | — | — | — | yes | `DiscordWebhookClient`, `DiscordWebhookConnectService`, `DiscordWebhookSessionAdapter` |

The adapter only translates: it receives the input/credential, calls the network and
classifies the outcome (refused / unreachable / connected) into the port's neutral result.
It holds no `DbContext`, no `ICredentialProtector`, no quota, no status rule. The existing
`DiscordWebhookUrl`, `MastodonCredentials`, `DiscordWebhookCredentials`,
`MastodonHostGuard` and `CapabilityOverridesFactory` stay where they are; the host guard
and the quota are called by the service, the URL/credential parsers are shared helpers.

### 2.4 Wiring and the architecture guard

- `ServiceRegistration.cs` keeps three `AddSocialAdapter<T>` lines. Because
  `AddSocialAdapter` forwards every implemented interface to the same singleton, the
  registry sees the same instance in each `IEnumerable<port>`.
- `SocialAdapterRegistryStartup` still resolves the registry at boot, now validating every
  port's network table.
- `SocialAdapterArchitecture.Spec.cs` is extended to the new port types (bare, array,
  `IEnumerable<>`, `IReadOnlyList<>`, `ICollection<>`, `IList<>`, and so on): only
  `SocialAdapterRegistry` and `SocialAdapterServiceCollectionExtensions` may take them. The
  new services take `ISocialAdapterRegistry`, never a port.
- `ServiceAttributeRegistration.Spec.cs` gains the new `[Service]` classes.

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

1. **Import is not a connector.** An aggregated account is created by "save the
   organisation key" (`IAggregatorAdapter.CheckKeyAsync`, already shipped) and "import
   these accounts" (`IAggregatorAdapter.ListAccountsAsync`, slice 2/3). The adapter talks
   to Zernio, not to Facebook, so forcing import through `ISocialConnector` would give one
   class two APIs and break the one-adapter-per-API rule. `SocialAccountConnectionService`
   gets `ImportAggregatedAsync` only when `ListAccountsAsync` lands.
2. **`ISocialConnector` stays native.** `ISocialConnector` means "the user handed us a
   credential for this platform's own API". A re-import or a "re-sync from Zernio" is the
   aggregator service's job.
3. **Session branch is explicit.** `SocialSessionService` receives the account's
   `DeliveryRoute` (the Zernio spec's `OpenSessionForRouteAsync`). For `Aggregator` it
   returns the identity-only `SocialSession` from the account's retained
   `aggregator_account_id`, without calling a connector or a native adapter. There is no
   fallthrough to Bluesky; an unmapped `(provider, route)` is an account failure naming
   the route.
4. **Publisher routing needs a route key.** `SocialAdapterRegistry.Publisher(network)`
   cannot serve a native Facebook account and an aggregated Facebook account at once.
   When the first native platform is approved, the publisher lookup becomes
   `(network, DeliveryRoute)` and `ReconcileRequest` dispatches on the publication's route
   snapshot. That change is publish-side, not connector-side, and must land in the Zernio
   slice that introduces the route; the connector migration must not pre-build it.
5. **No aggregate credential.** An aggregated account stores no platform token; its
   `SocialCredential` is empty/identity-only. `ISocialSessionProvider`, `Revoker` and
   `Refresher` are never selected for it.

---

## 3. Migration

Every PR is behaviour-identical: the assertions of the cited specs do not change, only
their fixture/type names. "Lines" are added non-test lines, excluding tests, generated
files and lockfiles; deletions are not counted.

### PR 1 — Ports, registry accessors, architecture guard (≈430 lines)

Add `ISocialConnector`, `ISocialOAuthConnector`, `ISocialTokenRevoker`,
`ISocialAccountRefresher` and their records; extend `SocialAdapterRegistry` with the four
accessors and their duplicate detection; let `MastodonSocialAdapter` and
`BlueskySocialAdapter` implement their ports by delegating to the methods they already
have (`RegisterAppAsync`, `SupportsPkceAsync`, `ExchangeCodeAsync`,
`VerifyCredentialsAsync`, `GetInstanceLimitsAsync`, `RevokeAsync`,
`CreateSessionAsync`); extend the architecture spec. No caller changes, no session
signature change, Discord connector deferred to PR 5 so no class depends on
`DiscordWebhookClient` twice.

**Proof:** the existing social and publishing suites pass unchanged;
`SocialAdapterRegistry.Spec.cs:17,25,35,45,58` (Pixelfed→Mastodon, unknown network,
duplicate claim, startup failure, resolve through the port) gain the same cases per new
port; `SocialAdapterArchitecture.Spec.cs:26,54,62,71` gains the new port shapes.

### PR 2 — `SocialSessionService` seam (≈90 lines)

Add the service as a pass-through over the existing `ISocialSessionProvider`;
`PublishPublicationJobHandler` injects `ISocialSessionService` instead of the port. The
service opens exactly what the routing adapter opened.

**Proof:** `BlueskySessionAdapter.Spec.cs:35,53,80,113,124`,
`MastodonOAuthService.Spec.cs:720,736`, `RoutingSocialSessionAdapter.Spec.cs:30` and
`PublishPublicationJobHandler.Spec.cs:2240` (`FakeSocialSessionProvider`) pass unchanged;
only the injected type changes.

### PR 3 — Session purity and registry routing (≈240 lines)

Change `ISocialSessionProvider.OpenAsync` to the `SessionRequest` shape; move the account
load, decryption and `NeedsReconnect` flip into `SocialSessionService`; implement
`OpenAsync` on the three network adapters; delete `BlueskySessionAdapter`,
`MastodonSessionAdapter`, `DiscordWebhookSessionAdapter` and
`RoutingSocialSessionAdapter`; the registry indexes the port by `Networks`.

**Proof:** the five `BlueskySessionAdapter.Spec` tests move to
`SocialSessionService.Spec` with the same assertions (opened values, refused→
`NeedsReconnect`, unusable credential, missing account, transient→no flip);
`MastodonOAuthService.Spec.cs:720,736` keep the token/host/handle and unreadable-credential
cases; `RoutingSocialSessionAdapter.Spec.cs:30` becomes a registry case;
`PublishPublicationJobHandler.Spec` keeps its fake but goes through the service;
`ServiceAttributeRegistration.Spec.cs:135,177` lists the new service.

### PR 4 — Bluesky connect/reconnect through the connection service (≈190 lines)

Add `SocialAccountConnectionService` with only the Bluesky methods; move
`ConnectForTenantAsync`/`ReconnectForTenantAsync` out of `SocialAccountService`;
`SocialAccountService` drops `IBlueskyClient` and `ICredentialProtector`. The two handlers
inject the new service; audit stays in the handlers.

**Proof:** `SocialAccountService.Spec.cs:31,61,83,103,227,263,290` move to
`SocialAccountConnectionService.Spec` with identical assertions;
`SocialAccountRefusal.Spec.cs:36`, `SocialAccountSecretLeak.Spec.cs:38`,
`ProviderDisabled.Spec.cs:86,99` pass unchanged.

### PR 5 — Discord connect absorbs the client and the flow class (≈230 lines)

Move `DiscordWebhookClient.VerifyAsync` into `DiscordWebhookSocialAdapter`; implement
`ISocialConnector`/`ISocialSessionProvider` on it; add `ConnectDiscordAsync` to the
connection service; `ConnectDiscordWebhookForTenant` calls the service; delete
`DiscordWebhookClient` and `DiscordWebhookConnectService`.

**Proof:** `DiscordWebhookConnectService.Spec.cs:67,88,110,126,142` move to the adapter or
the service with identical assertions (encrypted name-only storage, no URL/token in the
list item, bad URL without a request, nothing stored on refusal, same webhook =
reconnect); `DiscordWebhookReconnect.Spec.cs:57,102` and `DiscordWebhookUrl.Spec` pass
unchanged; the secret-leak spec covers the absorbed path.

### PR 6 — Mastodon/Pixelfed OAuth begin (≈300 lines)

Move the start half (`_FindOrRegisterAppAsync`, reservation/quota, PKCE probe, state
insert, URL build) into `SocialAccountConnectionService.BeginMastodonAsync`; the adapter's
`BeginAsync` owns the network calls and the URL/PKCE protocol. Delete
`MastodonOAuthService.StartAsync`.

**Proof:** `MastodonOAuthService.Spec.cs:74,86,110,313,339,375,398,426,473,498,531,557,572,601`
(host safety, one registration per host encrypted secret, state hash only, PKCE,
quota/reservation race, window) keep every assertion with a fake `ISocialOAuthConnector`;
`StartMastodonConnectForTenant.Spec.cs` (10 tests),
`ProviderDisabled.Spec.cs:114,129,156` and `MastodonReconnectAndQuota.Spec.cs:118,130`
pass unchanged.

### PR 7 — Mastodon/Pixelfed OAuth complete (≈330 lines)

Move the callback half (state consume, mismatch, limit read, store) into
`CompleteMastodonAsync`; the adapter's `CompleteAsync` does exchange + verify + limits;
delete `MastodonOAuthService.CompleteAsync`.

**Proof:** `MastodonOAuthService.Spec.cs:122,142,157,171,194,208,221,245,258,288,360,623,653,673`
keep every assertion (replay, foreign/expired state, refusal, limits refresh, Pixelfed
scopes, PKCE verifier, mismatch, normal reconnect); `CompleteMastodonConnectForTenant.Spec`
(10 tests) and `MastodonReconnectAndQuota.Spec.cs:78,102` pass unchanged.

### PR 8 — Disconnect and revoke (≈160 lines)

`SocialAccountConnectionService.DisconnectAsync` loads the account, calls
`registry.Revoker(provider)?.RevokeAsync(...)` after the local disconnect, erases the
secret and sets `Revoked`; delete `MastodonOAuthService.PrepareRevocationAsync` and
`RevokeBestEffortAsync`; the 5 s bound stays in the Mastodon adapter's revoke call.

**Proof:** `SocialAccountService.Spec.cs:151,176`,
`SocialAccountDisconnectProof.Spec.cs:35`,
`MastodonOAuthService.Spec.cs:691,707`,
`SocialAccountPublicationLifecycle.Spec.cs:88` keep every assertion (revoke then reject
reconnect, tenant isolation, best effort when the instance is down, every non-terminal
row paused).

### PR 9 — Daily limits refresh through a service (≈120 lines)

Add `SocialAccountLimitsService.RefreshAsync`; `MastodonInstanceLimitsRefreshHandler`
calls it instead of `IMastodonClient`.

**Proof:** `MastodonInstanceLimitsRefreshHandler.Spec.cs:127,151,173,198,216,236,252,266`
keep every assertion (one request per server, keep last known, live accounts only,
per-network identity, one server failing, all failing, idempotent re-run).

### PR 10 — Delete the transitional surfaces, consolidate fakes, update the guide (≈180 lines)

Delete `MastodonOAuthService`, `IMastodonClient`, `IBlueskyClient`,
`DiscordWebhookClient`, `DiscordWebhookConnectService`, `RoutingSocialSessionAdapter`,
`UnimplementedSocialSessionAdapter` (and its spec, plus the worker `TryAddScoped`
fallback), and the three session adapters. Replace the e2e fakes with one per network
implementing every port. Update the "Social networks (API)" row of
[`docs/guides/ports-and-adapters.md`](../guides/ports-and-adapters.md) to say connecting
follows the rule too.

**Proof:** the whole `Modules/SocialAccounts` and `Modules/Publishing` spec suites,
`AppRoleComposition.Spec` (the worker still resolves the session service) and the existing
e2e publish suite. No assertion changes.

### PR 11 — Aggregated route (later, with Zernio slice 2/3; not part of this migration)

Add `ImportAggregatedAsync` (calls `IAggregatorAdapter.ListAccountsAsync`), the explicit
`Aggregator` session branch, and the `(network, route)` publisher key when the first
native aggregated platform is approved. The four connect ports do not change.

**Proof:** the Zernio spec's slice tests (import idempotence, re-sync recovery, route
flip, session branch, reconcile by snapshot).

---

## 4. Risks and open questions

| # | Question / risk | Recommended answer |
|---|---|---|
| 1 | Is one `ISocialConnector` enough instead of the four connect ports? | No: a one-shot credential and an OAuth browser round trip have different call sites; one method would make Bluesky/Discord fake a "begin" step. Keep the split. |
| 2 | Does `ISocialSessionProvider` belong in this design at all? | Yes: it is a fourth call path and the job calls it directly today; keep it as a separate port, not folded into the connector. |
| 3 | Can the connection service own audit logging and queue pause/resume? | No: they are services and services must not depend on services. Keep them in the handlers, as today. |
| 4 | Who owns the `NeedsReconnect` flip? | `SocialSessionService` (business), with the job's flip kept as an idempotent safety net; remove it from the adapter. |
| 5 | Six registry accessors is a lot; should it be one generic `Port<T>`? | Keep six explicit accessors; generics hide the duplicate-network rule and the nullability of optional ports. |
| 6 | May two adapters claim the same network for different ports? | Yes, one per port (a network may publish and not revoke); two for the same port still fails at boot. |
| 7 | Does an aggregated account implement `ISocialConnector`? | No: import is `IAggregatorAdapter.ListAccountsAsync`; the connector means the platform's own API. |
| 8 | When does the publisher registry learn the delivery route? | With Zernio slice 2/3, in a publish-side PR; the connector migration must not pre-build it. |
| 9 | Is an identity-only `SocialSession` acceptable for aggregated accounts? | Yes, per the Zernio spec; `SocialSessionService` builds it from the retained `aggregator_account_id` and never calls a connector. |
| 10 | Can `UnimplementedSocialSessionAdapter` be deleted? | Yes: `AddAppServices` always registers the real port first; delete it with its spec and the worker `TryAddScoped` in PR 10. |
| 11 | Keep one `PUBLISHING_FAKE_PROVIDER` switch for connect and publish? | Yes: the fakes implement every port of their network, so one switch covers connect, session and publish. |
| 12 | Does the front change? | No: same routes, bodies and problem keys; only the API internals move. |
| 13 | The per-network result unions disappear from the ports; do we lose causes? | No: `Refused`/`Unreachable` keep the sanitised cause; provider policy outcomes (`QuotaExceeded`, `AccountMismatch`, `InvalidInstance`) stay service results. |
| 14 | Should `MastodonHostGuard` move into the adapter? | Keep it a shared pure helper called by the service; it validates user input before any network call and is also used by the handler tests. |
| 15 | Must `SocialAccountArchitecture.Spec` (tenant predicate) cover the new service file? | Yes: add the new file to its target list with a red/green proof in the PR that creates the service; same rule as `SocialAccountService`. |
| 16 | The OAuth start PR is the riskiest (quota reservation race). Split it? | Keep it one PR but land it behind the existing spec suite first; if the diff exceeds 600 lines, split into "service seam pass-through" + "move the logic". |
