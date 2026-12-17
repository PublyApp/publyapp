# Social account connection behind a port — design

**Status:** Design only; nothing in this record is implemented. **Date:** 2026-12-02

**Scope:** every API path that connects, reconnects, disconnects, opens a session for or refreshes a
social account (Bluesky, Mastodon, Pixelfed, Discord webhook), plus the aggregator-imported accounts
of [`2026-11-14-spec-zernio-provider.md`](2026-11-14-spec-zernio-provider.md).

**Rule:** [`docs/conventions/ports-and-adapters.md`](../conventions/ports-and-adapters.md):
one adapter per network implements every port that talks to that network's API; business code
calls a service, never a port; only wiring and tests import adapters.

## Decision summary

| #   | Decision                                                                                                                                                                                                                                                                                                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Publishing already follows the rule (`SocialPublishService` → `SocialAdapterRegistry` → `ISocialPublisher`); connecting is the remaining gap — three networks, three unrelated shapes, two of them calling a network client from a service.                                                                                                                                                                   |
| 2   | Four small connect ports, not one god `ISocialConnector`: one-shot credential connector, two-step OAuth connector, optional token revoker, optional limits refresher — segmented by the actual call sites.                                                                                                                                                                                                    |
| 3   | `SocialAccountConnectionService` is the only class the connect/reconnect/disconnect handlers call and owns quota, OAuth state, credential encryption, identity dedupe, status changes and the adapter choice, through the registry; it depends on `DbContext`, `ICredentialProtector` and the registry only, never on another service ([`csharp-coding-standards.md`](../guides/csharp-coding-standards.md)). |
| 4   | `SocialSessionService` makes the publish job's session open service → registry → `ISocialSessionProvider`, the shape #2528 gave publishing; the service loads the account and its protected blob, each adapter unprotects it with its own helper.                                                                                                                                                             |
| 5   | Each network ends with **one adapter class** implementing all its ports: `MastodonSocialAdapter` (publisher, OAuth, revoker, refresher, session), `BlueskySocialAdapter` (publisher, connector, session), `DiscordWebhookSocialAdapter` (publisher, connector, session); the eight transitional classes are deleted.                                                                                          |
| 6   | Aggregated accounts do not go through `ISocialConnector`: their "connect" is an organisation key plus a bulk import, which is Zernio's API, so it stays behind `IAggregatorAdapter`; the session and publisher seams get an explicit delivery-route branch so native and aggregated accounts of one platform can coexist.                                                                                     |

---

## 1. Today

### 1.1 Flow inventory

All paths are under `apps/api/Modules/SocialAccounts` unless a fuller path is given.
"HTTP" means an outbound network call; "writes" means rows this path persists itself.

| #   | Flow                             | Trigger → handler                                                                                                                 | Which code runs                                                                                                                                                                        | HTTP                                                                                                                      | Writes                                                                                                                      |
| --- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 1   | Bluesky connect                  | `POST /social-accounts/connect` → `Handlers/Tenant/CreateSocialAccountForTenant.cs:63` (`:93` calls the service)                  | `Services/SocialAccountService.cs:344-406`                                                                                                                                             | `IBlueskyClient.CreateSessionAsync` at `:350`                                                                             | `social_accounts` (protect at `:379`, insert `:400-405`)                                                                    |
| 2   | Bluesky reconnect                | `POST /social-accounts/{id}/reconnect` → `ReconnectSocialAccountForTenant.cs:43` (`:82`)                                          | `SocialAccountService.cs:408-462`: provider guard `:433`, session `:437`, protect `:451`                                                                                               | same client                                                                                                               | `social_accounts` update                                                                                                    |
| 3   | Mastodon/Pixelfed OAuth start    | `POST /social-accounts/mastodon/start` → `StartMastodonConnectForTenant.cs:61` (`:88`)                                            | `Providers/Mastodon/MastodonOAuthService.cs:121-208`: host guard `:128`, app lookup/registration `:150` → `:418-511`, PKCE probe `:174`, state insert `:178-189`, URL build `:202-207` | `IMastodonClient.RegisterAppAsync`, `SupportsPkceAsync` (implemented by `MastodonSocialAdapter.Client.cs:18,37`)          | `oauth_state`, `oauth_app_registrations` (reservation row)                                                                  |
| 4   | Mastodon/Pixelfed OAuth complete | `POST /social-accounts/mastodon/callback` → `CompleteMastodonConnectForTenant.cs:42` (`:65`)                                      | `MastodonOAuthService.cs:210-287`: state find/consume `:297-329`, mismatch check `:331-360`, limit read `:281`, store `:580-625`                                                       | `ExchangeCodeAsync`, `VerifyCredentialsAsync`, `GetInstanceLimitsAsync` (`MastodonSocialAdapter.Client.cs:48,73,86`)      | `oauth_state` consumed, `social_accounts` upsert + `capability_overrides`                                                   |
| 5   | Discord webhook connect          | `POST /social-accounts/discord-webhook` → `ConnectDiscordWebhookForTenant.cs:51` (`:88`)                                          | `Providers/Discord/DiscordWebhookConnectService.cs:53-120`: parse `:59`, verify `:64`, store `:100-118`                                                                                | `DiscordWebhookClient.VerifyAsync` at `DiscordWebhookClient.cs:34-63`                                                     | `social_accounts` upsert                                                                                                    |
| 6   | Disconnect (all networks)        | `POST /social-accounts/{id}/disconnect` → `DisconnectSocialAccountForTenant.cs:15`                                                | handler: prepare revoke `:47`, `SocialAccountService.DisconnectForTenantAsync` `:49` (`:463-488`), pause rows `:64-77`, revoke `:79` (`MastodonOAuthService.cs:362-416`)               | `IMastodonClient.RevokeAsync` (Mastodon/Pixelfed only; Bluesky and Discord do nothing)                                    | `social_accounts` status + empty secret, `publications` paused                                                              |
| 7   | Session open for publishing      | publish job `_OpenSessionAsync` (`Modules/Publishing/Jobs/PublishPublicationJobHandler.cs:294-329`, call `:90`, port call `:300`) | `ISocialSessionProvider` (`Services/ISocialSessionProvider.cs:12`) → `RoutingSocialSessionAdapter.cs:15` → per network                                                                 | Bluesky only: `IBlueskyClient.CreateSessionAsync` (`BlueskySessionAdapter.cs:73`)                                         | **Bluesky session adapter also writes** `social_accounts` `NeedsReconnect`/`LastError` at `BlueskySessionAdapter.cs:96-105` |
| 8   | Daily limits refresh             | system job `mastodon-instance-limits-refresh` → `Jobs/MastodonInstanceLimitsRefreshHandler.cs:25`                                 | job body `:47-130`, one request per `(provider, host)` at `:78`                                                                                                                        | `IMastodonClient.GetInstanceLimitsAsync`                                                                                  | `social_accounts.capability_overrides`                                                                                      |
| 9   | Aggregator key (reference)       | `PUT /aggregators/{kind}/connection`                                                                                              | `Modules/Aggregators/Services/AggregatorConnectionService.cs:78` (`SaveAsync`; the field is `:43`)                                                                                     | `IAggregatorAdapter.CheckKeyAsync` (`Modules/Aggregators/Ports/IAggregatorAdapter.cs:24`, `ZernioAggregatorAdapter.cs:9`) | `aggregator_connections`                                                                                                    |

Wiring: `Lib/ServiceRegistration.cs:201-205` (session adapters + routing seam), `:330-333`
(`AddSocialAdapter` + registry + startup check), `:345-353` (`PUBLISHING_FAKE_PROVIDER`), `:225`
(aggregator). `Adapters/SocialAdapterServiceCollectionExtensions.cs:8` registers one singleton per adapter
and forwards every interface to it; `Adapters/SocialAdapterRegistry.cs:10` indexes `ISocialPublisher` by
`Networks`; `Lib/Architecture/SocialAdapterArchitecture.Spec.cs:20` forbids any other constructor from
taking the publisher port.

### 1.2 The same need, four shapes

Bluesky connect lives in the read service `SocialAccountService` (`IBlueskyClient` at `:177`); Mastodon
connect is the 638-line `MastodonOAuthService` (network calls, `oauth_state`, quota + reservation race,
encryption, upsert, mismatch rule); Discord connect is `DiscordWebhookConnectService` beside
`DiscordWebhookClient`, plus a third class publishing and a fourth opening the session; session open
reads the database and decrypts the credential itself, the Bluesky one also writing the status.

### 1.3 What this violates

1. **Business code calls a network client.** `SocialAccountService` → `IBlueskyClient` (`:350`,
   `:437`) and `MastodonInstanceLimitsRefreshHandler` → `IMastodonClient` (`:78`): the defect #2528
   fixed for publishing; callers must know only the service.
2. **One network, several classes that talk to it.** Mastodon: `MastodonSocialAdapter` +
   `MastodonOAuthService` + `MastodonSessionAdapter` + `IMastodonClient`; Discord: `DiscordWebhookClient`
   - `DiscordWebhookConnectService` + `DiscordWebhookSessionAdapter` + `DiscordWebhookSocialAdapter`;
     Bluesky: `BlueskySocialAdapter` + `BlueskySessionAdapter` + `IBlueskyClient`. The API's URLs, errors
     and token shapes must be known in one place.
3. **Business policy in an adapter.** `BlueskySessionAdapter` writes `NeedsReconnect` + `LastError`
   (`:96-105`) while the job also flips the account (`PublishPublicationJobHandler.cs:923-943`): two
   writers, one rule.
4. **Ports without the rule's discipline.** `IMastodonClient` (`:12`) and `IBlueskyClient` (`:75`) are
   de-facto ports injected into business classes; their per-network unions (`MastodonResult<T>`,
   `BlueskySessionResult`, `DiscordVerifyResult`, `StartMastodonConnectResult`, …) make callers switch.
5. **A class that cannot exist in production.** `UnimplementedSocialSessionAdapter`
   (`apps/api/Infrastructure/Jobs/UnimplementedSocialSessionAdapter.cs:12`) is `TryAddScoped` _after_
   the real adapter (`JobsServiceRegistration.cs:112`), so no real role reaches it.
6. **No connect fake for e2e.** `PUBLISHING_FAKE_PROVIDER` swaps `ISocialPublisher` and the Bluesky
   session (`ServiceRegistration.cs:345-353`), but no connector: e2e can only connect through real
   clients.

The guide's "Moving to the rule" section ([`docs/guides/ports-and-adapters.md`](../guides/ports-and-adapters.md))
says nothing is pending; true for publishing only, its social row covering publish alone (updated in PR 10).

---

## 2. Target

### 2.1 Ports

Ports stay next to `ISocialPublisher` in `Modules/SocialAccounts/Adapters/`. "One need" means one
call site group; the two connector shapes are separate because a one-shot credential cannot share a
method with a browser round trip without faking a step the network does not have. Session open stays
its own port: called per publication, folding it in would make every publish pay a connect contract.

```csharp
// One-shot credential connect (Bluesky app password, Discord webhook).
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

// Two-step OAuth connect (Mastodon/Pixelfed today; Facebook, Instagram, LinkedIn, X later).
public interface ISocialOAuthConnector {
	IReadOnlySet<SocialProvider> Networks { get; }
	Task<OAuthBeginResult> BeginAsync(OAuthBeginRequest request, CancellationToken cancellationToken);
	Task<OAuthCompleteResult> CompleteAsync(OAuthCompleteRequest request, CancellationToken cancellationToken);
}
// ClientSecret is a secret; ToString/_PrintMembers render it [REDACTED].
public sealed record OAuthClientRegistration(string ClientId, string ClientSecret);
public sealed record OAuthBeginRequest(
	SocialProvider Provider, string Host, string RedirectUri, string Scopes, string State,
	OAuthClientRegistration? KnownClient);
public abstract record OAuthBeginResult {
	// NewClient is null when KnownClient was reused; CodeVerifier is null when the instance
	// does not advertise PKCE. Both are write-only from the service's view, and both are
	// redacted when printed.
	public sealed record Ready(string AuthorizeUrl, string? CodeVerifier, OAuthClientRegistration? NewClient) : OAuthBeginResult;
	public sealed record Refused(string Cause) : OAuthBeginResult;
	public sealed record Unreachable(string Cause) : OAuthBeginResult;
}
public sealed record OAuthCompleteRequest(
	SocialProvider Provider, string Host, OAuthClientRegistration Client,
	string RedirectUri, string Code, string? CodeVerifier);
public abstract record OAuthCompleteResult {
	// AccessToken is a secret and is redacted when printed, like Client/CodeVerifier.
	public sealed record Connected(
		SocialIdentity Identity, string AccessToken, string? CapabilityOverrides) : OAuthCompleteResult;
	public sealed record Refused(string Cause) : OAuthCompleteResult;
	public sealed record Unreachable(string Cause) : OAuthCompleteResult;
}

// Optional teardown and refresh: a publish-only network implements neither; the registry
// returns null, it never throws "not supported".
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

// Session open: the account id goes away, the service does the lookup, and the adapter
// receives the stored blob and unprotects it itself.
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
`SocialCredential(string Secret, string? Host, string? GuildId)` are neutral records. **Every
record in the port surface that carries a secret overrides `ToString`/`_PrintMembers` and prints
`[REDACTED]`:** `SocialCredential.Secret`, `ConnectRequest.AppPassword.Secret`,
`ConnectRequest.WebhookUrl.Url` (the Discord webhook token rides in the path),
`OAuthClientRegistration.ClientSecret`, `OAuthCompleteRequest.Code`/`CodeVerifier`,
`OAuthBeginResult.Ready.CodeVerifier`, `OAuthCompleteResult.Connected.AccessToken` and
`RevokeRequest.AccessToken`. A record that only nests a secret-bearing record
(`OAuthBeginRequest.KnownClient`, `OAuthCompleteRequest.Client`, `RevokeRequest.Client`,
`ConnectResult.Connected.Credential`) is safe through the nested `ToString`; the spec pins both
renderings and one redaction test per record (`SocialSessionSecretRedaction.Spec.cs:13-66`, PR 1);
these records are never serialised, never logged, never stored in cleartext.

For Mastodon and Discord the session method makes no HTTP call: it unprotects the stored blob with
its network helper (`MastodonCredentials.Unprotect`, `DiscordWebhookCredentials.Unprotect`, raw app
password for Bluesky) and translates it into the session shape (instance base URL, Discord channel-link
prefix). The unprotect lives on the network adapter, not the service, so one class owns every network shape.

### 2.2 Services

**`SocialAccountConnectionService`** (`Modules/SocialAccounts/Services/`,
`[Service(ServiceLifetime.Scoped)]` with `ISocialAccountConnectionService`), the only entry point of
the connect/reconnect/disconnect handlers. Dependencies: `AppDbContext`, `ICredentialProtector`,
`ISocialAdapterRegistry` and `FRONT_URL` (OAuth redirect URI). It owns, in one place:

- the provider-enabled check at the callback step, through the same `Func<SocialProvider, bool>` the
  handler passes today (its fast pre-check stays, because `IProviderAvailability` is a service);
- the per-tenant new-host quota and its reservation race (Mastodon/Pixelfed), and the `oauth_state`
  lifetime, single use and PKCE verifier storage;
- identity dedupe on `(tenant, provider, external_account_id)` and the reconnect-mismatch rule;
- `Protect` of every stored credential and the `CapabilityOverrides` write; `Unprotect` of an OAuth
  app registration's client secret (the session credential is unprotected by its adapter, §2.1);
- `Status = Active`, `LastError = null`, `LastSuccessAt`;
- disconnect: **capture** the revoke material (host, client id/secret, access token) while the secret
  still exists, erase the secret and set `Status = Revoked`, save, and return the captured request;
  the handler pauses the account's publications, then calls `RevokeBestEffortAsync` with it.

It returns the typed results the handlers already map (`ConnectSocialAccountResult`,
`ReconnectSocialAccountResult`, `DisconnectSocialAccountResult`, `StartMastodonConnectResult`,
`CompleteMastodonConnectResult`, `ConnectDiscordWebhookResult`), so the HTTP contract and the front do
not change. The three result unions move next to the service in the PR that removes their last use:
`ConnectDiscordWebhookResult` in PR 5, `StartMastodonConnectResult` in PR 6,
`CompleteMastodonConnectResult` in PR 7 (their declaring files die in PR 10).

Audit logging and publication pause/resume stay in the handlers: they need `IAuditLogService`,
`IPublicationQueueService` and `IPublicationStatusTransitionService`, which are services, and a
service must not depend on another service. That is the existing split
(`CompleteMastodonConnectForTenant.cs:118-132`, `ConnectDiscordWebhookForTenant.cs:137-151`,
`DisconnectSocialAccountForTenant.cs:64-93`).

**`SocialSessionService`** (`Modules/SocialAccounts/Services/`,
`[Service(ServiceLifetime.Scoped)]`). The publish job injects `ISocialSessionService` instead of
`ISocialSessionProvider`. Two entry points:

```csharp
Task<SocialSessionResult> OpenAsync(Guid accountId, CancellationToken cancellationToken);
// Added in PR 11, with the DeliveryRoute columns (Zernio slice 2): the two reconcile sites
// pass each publication's own route snapshot.
Task<SocialSessionResult> OpenForRouteAsync(Guid accountId, DeliveryRoute route, CancellationToken cancellationToken);
```

Steps, in this order (the route decides before any credential is read). Steps 1–2's route fields
arrive with the Zernio `DeliveryRoute` columns (slice 2): PR 3 implements the native path only, PR 11
adds the route branch and `OpenForRouteAsync`.

1. Load the account's provider, `DeliveryRoute`, `ExternalAccountId`, `DisplayHandle`, protected blob
   and `AggregatorAccountId`; missing row → `AccountFailure("social account not found")`, as today.
2. Resolve the route: the `route` argument when `OpenForRouteAsync` was called, otherwise the
   account's current `DeliveryRoute`.
3. `Aggregator` → the identity-only `SocialSession(Did: aggregatorAccountId, Handle: displayHandle,
   AccessJwt: "", PdsHost: "")` from the retained `aggregator_account_id` (Zernio spec): no credential
   read, no adapter call; a null id is an `AccountFailure` naming the route.
4. `Native` → `registry.Session(provider)`; `null` → `AccountFailure($"no session provider is
   registered for network '{provider}'")`, the exact text `RoutingSocialSessionAdapter.Spec.cs:30-54`
   pins today. Otherwise `OpenAsync(new SessionRequest(provider, externalAccountId, displayHandle,
   protectedBlob))`; the adapter unprotects and answers `AccountFailure("no usable stored
   credential")` (same text as today) or `Transient`.
5. On an adapter `AccountFailure`, flip `NeedsReconnect`, `LastError` and `UpdatedAt` with a conditional
   `ExecuteUpdateAsync` (`a.Id == accountId && a.Status != SocialAccountStatus.Revoked`), never an in-memory
   check: the step-1 status is stale after the adapter call, so a disconnect committed during it wins.

The job keeps its own guarded flip as an idempotent safety net. Because the service never
switches on the provider, a new network adds an adapter without editing it.

**`SocialAccountLimitsService`** (`Modules/SocialAccounts/Services/`, `[Service(ServiceLifetime.Scoped)]`
with `ISocialAccountLimitsService`). `Task<LimitsRefreshResult> RefreshAsync(CancellationToken)`, where
`LimitsRefreshResult(int Refreshed, int Unchanged, int Failed)`, keeps the `(provider, host)` grouping, the
"keep last known limits" rule and the save-per-server loop, so `MastodonInstanceLimitsRefreshHandler` keeps
its counters, log line and `failed == targets.Count` → `JobOutcome.Retry`; no service-to-service call.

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
network is not served, because those calls only happen after the network was selected. `Session`,
`Revoker` and `Refresher` return `null` so the service asks "does this network have this ability?"
without an exception: `SocialSessionService` turns a null `Session` into the today-compatible
`AccountFailure` rather than throwing, so a corrupted `social_provider` row (enum 99) still
pauses the publication with a cause instead of crashing the job. A duplicate claim on the same
port and network still fails in the constructor, so boot fails, not the first request; a port no
adapter claims is valid, so PR 1 can land the accessors before any connector exists.

### 2.3 Adapter matrix

| Adapter (one per network)                     | Publisher (existing) | Connector          | OAuth | Revoker | Refresher | Session | Absorbs                                                                                |
| --------------------------------------------- | -------------------- | ------------------ | ----- | ------- | --------- | ------- | -------------------------------------------------------------------------------------- |
| `MastodonSocialAdapter` (Mastodon + Pixelfed) | yes                  | —                  | yes   | yes     | yes       | yes     | `MastodonOAuthService` network calls, `MastodonSessionAdapter`, `IMastodonClient`      |
| `BlueskySocialAdapter`                        | yes                  | yes (app password) | —     | —       | —         | yes     | `BlueskySessionAdapter`, `IBlueskyClient`                                              |
| `DiscordWebhookSocialAdapter`                 | yes                  | yes (webhook URL)  | —     | —       | —         | yes     | `DiscordWebhookClient`, `DiscordWebhookConnectService`, `DiscordWebhookSessionAdapter` |

The adapter only translates: it receives the input or stored blob, calls the network or unprotects, and
classifies the outcome (refused / unreachable / connected) into the port's neutral result. It holds no
`DbContext`, quota, status rule or policy; it may take `ICredentialProtector` for the session unprotect
(§2.1). `DiscordWebhookUrl`, `MastodonCredentials`, `DiscordWebhookCredentials`, `MastodonHostGuard`
and `CapabilityOverridesFactory` stay put; the service calls the host guard and the quota.

### 2.4 Wiring and the architecture guard

- `ServiceRegistration.cs` keeps three `AddSocialAdapter<T>` lines; it forwards every implemented
  interface to the same singleton, so the registry sees one instance per port.
- `SocialAdapterRegistryStartup` still resolves the registry at boot, so every port table is built
  once and a duplicate `(port, network)` fails the boot; a port no adapter claims stays valid (the
  accessor's null/throw covers it at call time, PR 1 relies on it).
- `SocialAdapterArchitecture.Spec.cs` is extended to the new port types (bare, array, `IEnumerable<>`,
  `IReadOnlyList<>`, `ICollection<>`, `IList<>`, …): only `SocialAdapterRegistry` and
  `SocialAdapterServiceCollectionExtensions` may take them; the new services take the registry.
- `Lib/DI/ServiceAttributeRegistration.Spec.cs` gains the three new `[Service]` classes
  (`ISocialAccountConnectionService`, `ISocialAccountLimitsService`, `ISocialSessionService`).

### 2.5 Tests and e2e fakes

- Unit specs replace the bespoke client fakes (`FakeMastodonClient`, `FakeBlueskyClient`, the two
  `FakeDiscord : HttpMessageHandler` handlers at `DiscordWebhookConnectService.Spec.cs:160` and
  `DiscordWebhookReconnect.Spec.cs:167`) with one **memory adapter per port**: a fake connector records
  the request and returns a scripted `ConnectResult`, a fake session provider a scripted
  `SocialSessionResult`; assertions move to what the port received, never to an HTTP handler spy.
- E2E: keep the single `PUBLISHING_FAKE_PROVIDER` switch, but the fakes become one per network
  implementing every port it serves (`FakeBlueskySocialAdapter`, `FakeMastodonSocialAdapter`,
  `FakeDiscordSocialAdapter`). This removes the split where `FakeBlueskyPublishAdapter` also claims
  Discord (`Modules/Publishing/Providers/Fakes/FakeBlueskyPublishAdapter.cs:33-35`); connect, publish
  and session then run through the same registry, so an e2e connect is service → registry → fake.

### 2.6 Aggregated accounts (Zernio spec)

The Zernio spec predates #2528 and names `IPublishProvider` / `RoutingPublishProvider`, which map
onto `ISocialPublisher` / `SocialAdapterRegistry`. Its account-side constraints:

1. **Import is neither a connector nor a connection-service method.** An aggregated account is
   created by "save the organisation key" (`IAggregatorAdapter.CheckKeyAsync`, shipped) and "import
   these accounts" (`ListAccountsAsync`, slice 2/3); the adapter talks to Zernio, not Facebook, so
   import lives in the Aggregators module (where the Zernio spec puts it): `AggregatorImportService`
   or `AggregatorConnectionService.ImportAsync` behind `IAggregatorKeyStore`, no duplicated key
   decryption; `SocialAccountConnectionService` keeps native credentials only.
2. **`ISocialConnector` stays native** — a credential for the platform's own API; a re-import or re-sync from Zernio is the aggregator service's job.
3. **The session branch is explicit and comes first** (§2.2): `Aggregator` returns the identity-only
   `SocialSession` from the retained `aggregator_account_id`, without a connector or native adapter,
   so an imported account that stores no token never reaches the "no usable stored credential" branch
   that pauses it and flips it to `NeedsReconnect` (the Zernio N1 bug). No fallthrough to Bluesky; an
   unmapped `(provider, route)` is an account failure naming the route. The job calls `OpenForRouteAsync`
   at both reconcile sites with each publication's own route snapshot; the publish uses the current route.
4. **Publisher routing needs a route key.** `Publisher(network)` cannot serve a native and an
   aggregated Facebook account at once. **One trigger:** the lookup becomes `(network, DeliveryRoute)`
   and `ReconcileRequest` dispatches on the publication's snapshot in the Zernio slice that
   introduces the aggregator publish route (slice 3, `AggregatorPublishProvider` +
   `EnabledAggregatedPlatforms = {Facebook}`), not when a native platform is approved. Without it that
   slice has no publisher entry; the connector migration must not pre-build any of it.
5. **No aggregate credential.** An aggregated account stores no platform token (empty protected
   value); `ISocialSessionProvider`, `Revoker` and `Refresher` are never selected for it, because the
   route branch returns before the provider lookup.

---

## 3. Migration

Every PR is behaviour-identical: the cited specs keep their assertions, only fixture/type names
change — except where a PR says otherwise and lists the moved or rewritten assertion. "Lines" are
added non-test lines (tests, generated files and lockfiles excluded); deletions do not count.

### PR 1 — Ports, registry accessors, architecture guard (≈430 lines)

Add `ISocialConnector`, `ISocialOAuthConnector`, `ISocialTokenRevoker`, `ISocialAccountRefresher`
and their records with the redacted `ToString`/`_PrintMembers` of §2.1; extend
`SocialAdapterRegistry` with the four accessors whose port shape needs no session change
(`Connector`, `OAuthConnector`, `Revoker`, `Refresher`) plus duplicate detection (`Session` arrives
in PR 3: today's `ISocialSessionProvider` has no `Networks` to index). Only `MastodonSocialAdapter`
implements ports here, and only the two that are pure delegation: `ISocialTokenRevoker`
(`RevokeAsync`) and `ISocialAccountRefresher` (`GetInstanceLimitsAsync` + `ToCapabilityOverrides`).
`ISocialConnector` is deferred to PR 4/5 (Bluesky/Discord) because the connect flow still lives in
`SocialAccountService`/`DiscordWebhookConnectService`; `ISocialOAuthConnector` to PR 6/7 because
`BeginAsync`/`CompleteAsync` are the `MastodonOAuthService.cs:121-287` flow and
`MastodonSocialAdapter` has no `CreateSessionAsync` (only `MastodonSessionAdapter` does).

**Proof:** the existing social and publishing suites pass unchanged;
`SocialAdapterRegistry.Spec.cs:17,25,35,45,58` (Pixelfed→Mastodon, unknown network, duplicate claim,
startup failure, resolve through the port) gain the same cases per new port, including an empty table;
`SocialAdapterArchitecture.Spec.cs:26,54,62,71` gains the new port shapes, and
`SocialSessionSecretRedaction.Spec.cs:13-66` one redaction test per new record (including
`WebhookUrl.Url`, `ClientSecret`, `CodeVerifier`, `AccessToken`).

### PR 2 — `SocialSessionService` seam (≈90 lines)

Add the service as a pass-through over the existing `ISocialSessionProvider`;
`PublishPublicationJobHandler` injects `ISocialSessionService` instead of the port
(`PublishPublicationJobHandler.cs:31,48`). The service opens exactly what the routing adapter opened.

**Proof:** `BlueskySessionAdapter.Spec.cs:35,53,80,113,124`, `MastodonOAuthService.Spec.cs:720,736`
and `RoutingSocialSessionAdapter.Spec.cs:30` pass unchanged; `PublishPublicationJobHandler.Spec.cs`'s
job construction (`:129-145`) and scripted `FakeSocialSessionProvider` (`:2240-2256`) become
`FakeSocialSessionService`, with identical assertions.

### PR 3 — Session purity and registry routing (≈240 lines)

Change `ISocialSessionProvider.OpenAsync` to the `SessionRequest` shape; move the account load, the
`NeedsReconnect` flip (a conditional update guarded by `Status != Revoked`) and the credential unprotect
(into the three network adapters) out of it; implement `OpenAsync` on the adapters; delete
`BlueskySessionAdapter`, `MastodonSessionAdapter`, `DiscordWebhookSessionAdapter` and
`RoutingSocialSessionAdapter`; the registry gains the `Session` accessor, indexes the port by `Networks`
and returns null for an unserved network, which the service answers with
`AccountFailure("no session provider is registered for network '…'")`, so
`RoutingSocialSessionAdapter.Spec.cs:30-54` keeps its assertion.
In the same PR, the e2e fake mode drops the old `FakeBlueskySessionAdapter` registration as a second Bluesky
`ISocialSessionProvider` and registers the updated fake through the registry, or the fake-mode host fails at boot.

**Proof:** the e2e publish-now flow boots and passes in fake mode (`docker-compose.test.yml`); the five `BlueskySessionAdapter.Spec` tests move to `SocialSessionService.Spec` with the same
assertions (opened values, refused→`NeedsReconnect`, unusable credential, missing account, transient→no
flip), plus a disconnect committed during the adapter call, proving the conditional flip leaves `Revoked`;
`MastodonOAuthService.Spec.cs`'s three `new MastodonSessionAdapter(...)` uses (`:282,724,743`) are rewritten
against `MastodonSocialAdapter` (the two session cases move to `MastodonSocialAdapter.Spec`) with the same
token/host/handle and unreadable-credential facts. Every other implementer takes the new signature here: `UnimplementedSocialSessionAdapter` (throws from `OpenAsync`), its
spec `:41`, `FakeBlueskySessionAdapter:20`, the two private providers in `BlueskySocialAdapter.Spec.cs:1209,1225`
(dummy results), and the Discord session probe at `DiscordWebhookConnectService.Spec.cs:98` (rewritten
against `DiscordWebhookSocialAdapter`). Then `RoutingSocialSessionAdapter.Spec.cs:30` becomes a registry case (null `Session` → the same
`AccountFailure`, enum 99 included); `PublishPublicationJobHandler.Spec` keeps its `FakeSocialSessionService`
through the service; `Lib/DI/ServiceAttributeRegistration.Spec.cs:135,177` lists the new service.

### PR 4 — Bluesky connect/reconnect through the connection service (≈190 lines)

Add `SocialAccountConnectionService` with only the Bluesky methods; move
`ConnectForTenantAsync`/`ReconnectForTenantAsync` out of `SocialAccountService`; `BlueskySocialAdapter`
implements `ISocialConnector` by delegating to `IBlueskyClient.CreateSessionAsync`, and the service
calls `registry.Connector(SocialProvider.Bluesky).ConnectAsync(new ConnectRequest.AppPassword(...))`
— it keeps dedupe, `Protect` and the status writes. `SocialAccountService` drops `IBlueskyClient` and
`ICredentialProtector`. The two handlers inject the new service; audit stays in the handlers.

**Proof:** `SocialAccountService.Spec.cs:31,61,83,103,227,263,290` move to
`SocialAccountConnectionService.Spec` with identical assertions; `SocialAccountRefusal.Spec.cs:36`,
`SocialAccountSecretLeak.Spec.cs:38`, `ProviderDisabled.Spec.cs:86,99` pass unchanged. Two guards move:
`Data/DbContext/RequireTenantScope.Spec.cs:31-36,62-68` drops the `ICredentialProtector`/`IBlueskyClient`
arguments from `_Social`, removes `ReconnectForTenantAsync` and adds the connection service's Bluesky
methods; `Lib/Architecture/SocialAccountArchitecture.Spec.cs:42-73` enumerates
`SocialAccountConnectionService.cs` (hardcoded today).

### PR 5 — Discord connect absorbs the client and the flow class (≈230 lines)

Move `DiscordWebhookClient.VerifyAsync` into `DiscordWebhookSocialAdapter`; implement
`ISocialConnector`/`ISocialSessionProvider` on it; add `ConnectDiscordAsync` to the connection service;
`ConnectDiscordWebhookForTenant` calls the service; move `ConnectDiscordWebhookResult`
(`DiscordWebhookConnectService.cs:9-25`) into `SocialAccountConnectionService.cs`; delete
`DiscordWebhookClient` and `DiscordWebhookConnectService`.

**Proof:** `DiscordWebhookConnectService.Spec.cs:67,88,110,126,142` move to the adapter or the service
with identical assertions (encrypted name-only storage, no URL/token in the list item, bad URL without a
request, nothing stored on refusal, same webhook = reconnect); `DiscordWebhookReconnect.Spec.cs:57,102`
and `DiscordWebhookUrl.Spec` pass unchanged; the secret-leak spec covers the absorbed path.

### PR 6 — Mastodon/Pixelfed OAuth begin (≈300 lines)

**One owner for each step.** `SocialAccountConnectionService.BeginMastodonAsync` mints the `oauth_state`
before calling the adapter, inserts it only when `BeginAsync` returns `Ready`, owns the reservation/quota
(`_ReserveAsync`) and stores the returned `NewClient`; the adapter's `BeginAsync` is the only URL builder,
receives the state in `OAuthBeginRequest` and owns `RegisterAppAsync` and the PKCE probe. The service hands
it the known registration, never calls `IMastodonClient`, and deletes the reservation on every non-`Ready`
outcome (refused, unreachable, cancelled), as `MastodonOAuthService.cs:500-507` does in its `finally`.
Move `StartMastodonConnectResult` (`MastodonOAuthService.cs:20-34`) into `SocialAccountConnectionService.cs`;
`MastodonOAuthService.StartAsync` stays in place for the completion tests until PR 7 deletes it.

`StartAsync` is 88 lines (`:121-208`); split it into named private steps (`_ResolveHost`,
`_EnsureReconnectTarget`, `_ResolveClientRegistration`, `_SweepExpiredStatesAsync` — the expired-row
sweep at `:165-169` — `_MintStateAsync`, `_CallBeginAsync`) so every function added or modified stays
at cognitive complexity ≤ 15 (`AGENTS.md`, quality gate; the cap applies to the PR's new bodies too).

**Proof:** `MastodonOAuthService.Spec.cs:74,86,110,375,398,426,473,498,531,557,601` (host safety, one
registration per host encrypted secret, state hash only, PKCE, quota/reservation race, window) move to
`SocialAccountConnectionService.Spec` with every assertion, against a fake `ISocialOAuthConnector`;
`StartMastodonConnectForTenant.Spec.cs` (10 tests) passes unchanged; the combined begin+complete tests
(`:313,339,572`) still call the old `StartAsync`/`CompleteAsync` and move in PR 7. The quota constants
and `Hash` stay on `MastodonOAuthService` until PR 7. Update `docs/guides/social-accounts.md:142`.

### PR 7 — Mastodon/Pixelfed OAuth complete (≈330 lines)

**One owner for each step.** `CompleteMastodonAsync` owns the state consume, the reconnect-mismatch
rule, the account store and the `CapabilityOverrides` write — **only when
`OAuthCompleteResult.Connected.CapabilityOverrides` is non-null**, so a null keeps the last known limits
as `_StoreAccountAsync` does today; the adapter's `CompleteAsync` does the
exchange + credentials verify + limits read and returns them in `OAuthCompleteResult.Connected`. The
service does not read limits itself. `_FindReconnectMismatchAsync` first revokes the wrong account's
token best effort (`registry.Revoker(provider)?.RevokeAsync(...)`, today `MastodonOAuthService.cs:352`),
then returns `AccountMismatch`. Delete `MastodonOAuthService.StartAsync` and `CompleteAsync`, and move
`CompleteMastodonConnectResult` (`MastodonOAuthService.cs:36-60`) into `SocialAccountConnectionService.cs`.

`CompleteAsync` is 78 lines (`:210-287`); split it into named private steps (`_ConsumeStateAsync`,
`_ResolveClientAsync`, `_ExchangeAndVerifyAsync`, `_FindReconnectMismatchAsync`, `_StoreAccountAsync`)
with the same ≤ 15 cognitive complexity budget.

**Proof:** `MastodonOAuthService.Spec.cs:122,142,157,171,194,208,221,245,258,288,313,339,360,572,623,653,673`
move to `SocialAccountConnectionService.Spec` with every assertion (replay, foreign/expired state,
refusal, limits refresh including the null-keeps-last-known case at `:245`, Pixelfed scopes, PKCE
verifier, mismatch, normal reconnect, the combined begin+complete cases). `Hash`, `Scopes`,
`PixelfedScopes` and `MaxNewHostRegistrationsPerTenant` move here; `ProviderDisabled.Spec.cs:167,183`,
`MastodonReconnectAndQuota.Spec.cs:135,140` and `MastodonOAuthService.Spec.cs:307` rename them.
`CompleteMastodonConnectForTenant.Spec` (10 tests) and `MastodonReconnectAndQuota.Spec.cs:78,102` pass unchanged.

### PR 8 — Disconnect and revoke (≈160 lines)

`SocialAccountConnectionService.DisconnectAsync` loads the account, **captures** the `RevokeRequest`
(provider, host, the app registration's client id/secret, access token) while the secret still exists
— the same work `PrepareRevocationAsync` does today (`MastodonOAuthService.cs:362-396`) — erases the
secret and sets `Status = Revoked`, saves, and returns the captured request (`RevokeRequest?`, null
when the network cannot revoke) alongside the existing `DisconnectSocialAccountResult`. The handler keeps today's
order: it pauses the account's non-terminal publications (`DisconnectSocialAccountForTenant.cs:64-77`),
then calls `RevokeBestEffortAsync(captured)`, a 5 s linked CTS swallowing the timeout and
`HttpRequestException`, exactly as `:402-416` does today. Both helpers move into the connection
service; the adapter's `RevokeAsync` does no timeout of its own.

**Proof:** `SocialAccountDisconnectProof.Spec.cs:35` and
`SocialAccountPublicationLifecycle.Spec.cs:88` keep every assertion (revoke then reject reconnect,
every non-terminal row paused). The two `SocialAccountService.Spec.cs:151,176` disconnect tests move to
`SocialAccountConnectionService.Spec` with identical assertions (revoked + erased, tenant isolation),
and the two `MastodonOAuthService.Spec.cs:691,707` tests move there **rewritten** against
`DisconnectAsync` with the same two facts: (a) the revoke still carries the host/client secret/token
after the local erase (captured first), and (b) a dead instance never fails the disconnect; the literal
"erases FIRST, prepared revoke still works" flow (`:696-703`) becomes "captures, erases, pauses, then revokes".
`docs/guides/social-accounts.md:106` names the order and the new service name.
`Data/DbContext/RequireTenantScope.Spec.cs:62-68` removes `DisconnectForTenantAsync` and adds
`SocialAccountConnectionService.DisconnectAsync`.

### PR 9 — Daily limits refresh through a service (≈120 lines)

Add `SocialAccountLimitsService.RefreshAsync`; `MastodonInstanceLimitsRefreshHandler` calls it
instead of `IMastodonClient`.

**Proof:** `MastodonInstanceLimitsRefreshHandler.Spec.cs:127,151,173,198,216,236,252,266` keep every
assertion (one request per server, keep last known, live accounts only, per-network identity, one
server failing, all failing, idempotent re-run); `_Handler` and `RecordingClient` (`:17-58,110`) are replaced
by a fake `ISocialAccountLimitsService` with the same scripted per-host outcomes.

### PR 10 — Delete the transitional surfaces, consolidate fakes, update the guide (≈180 lines)

Each remaining deletion happens here, once, in the PR that removes its last use: `MastodonOAuthService`
(the class, after PR 6/7/8 removed its members), the `IMastodonClient`/`IBlueskyClient` interfaces only, and
`UnimplementedSocialSessionAdapter` (`apps/api/Infrastructure/Jobs/UnimplementedSocialSessionAdapter.cs`,
its spec and the worker `TryAddScoped` fallback at `JobsServiceRegistration.cs:112`). The client records
stay: `MastodonResult<T>`, `MastodonApp`, `MastodonAccountInfo`, `MastodonInstanceLimits` +
`ToCapabilityOverrides` move beside `MastodonSocialAdapter`, while `BlueskyCredentials`, `BlueskyIdentity`
and `BlueskySessionResult` move beside `BlueskySocialAdapter`. The session adapters and
`RoutingSocialSessionAdapter` died in PR 3; `DiscordWebhookClient` and
`DiscordWebhookConnectService` in PR 5 — not listed again. Replace the e2e fakes with one per network
implementing every port, and under `PUBLISHING_FAKE_PROVIDER` `RemoveAll` every port's real registration
(`ServiceRegistration.cs:345-353` removes only `ISocialPublisher` today) so the registry keeps one
adapter per network; update the "Social networks (API)" row of
[`docs/guides/ports-and-adapters.md`](../guides/ports-and-adapters.md) to say connecting follows the rule.

**Proof:** the whole `Modules/SocialAccounts` and `Modules/Publishing` spec suites, the existing e2e
publish suite, and these explicit changes: **before** deleting the placeholder, add to
`AppRoleComposition.Spec` (worker test, `:110-140`) one assertion that `ISocialSessionService` and
`PublishPublicationJobHandler` resolve in the worker graph and that the resolved service is not the
placeholder; then delete `UnimplementedSocialSessionAdapter.Spec.cs`, whose throw-loudly test has no
meaning without the placeholder and is replaced by that not-the-placeholder assertion. No other
assertion changes.

### PR 11 — Aggregated route (later, with Zernio slice 2/3; not part of this migration)

Add the import to the Aggregators module (`AggregatorImportService` or
`AggregatorConnectionService.ImportAsync`, behind `IAggregatorKeyStore`, calling
`IAggregatorAdapter.ListAccountsAsync`) — not to `SocialAccountConnectionService`. Add the explicit
`Aggregator` session branch and `OpenForRouteAsync(accountId, route)`, used at both reconcile sites
with each publication's snapshot. Add the `(network, DeliveryRoute)` publisher key in the same Zernio
slice that introduces the aggregator publish route (slice 3: `AggregatorPublishProvider` +
`EnabledAggregatedPlatforms = {Facebook}`), not when a native platform is approved. The four connect
ports do not change.

**Proof:** the Zernio spec's slice tests (import idempotence, re-sync recovery, route flip, session
branch, reconcile by snapshot) plus a route-flip case proving an ambiguous publication is reconciled
through its own snapshot, not the account's current route.

---

## 4. Risks and open questions

| #   | Question / risk                                                            | Recommended answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Is one `ISocialConnector` enough instead of the four connect ports?        | No: a one-shot credential and an OAuth browser round trip have different call sites; one method would make Bluesky/Discord fake a "begin" step. Keep the split.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 2   | Does `ISocialSessionProvider` belong in this design at all?                | Yes: it is a fourth call path and the job calls it directly today; keep it as a separate port, not folded into the connector.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 3   | Can the connection service own audit logging and queue pause/resume?       | No: they are services and services must not depend on services. Keep them in the handlers, as today.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 4   | Who owns the `NeedsReconnect` flip?                                        | `SocialSessionService` (business), conditional at write time (`ExecuteUpdateAsync` with `Status != Revoked`) so a disconnect committed during the adapter call is never undone; the job's guarded flip stays as an idempotent safety net; remove the unguarded adapter write.                                                                                                                                                                                                                                                                                                                                                                                              |
| 5   | Six registry accessors, and may two adapters claim one network?            | Keep six explicit accessors — generics hide the duplicate-network rule and the nullability of optional ports; one adapter per port is fine (a network may publish and not revoke), two for the same port fail at boot.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 6   | Does an aggregated account implement `ISocialConnector`?                   | No: import is `IAggregatorAdapter.ListAccountsAsync`; the connector means the platform's own API.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 7   | When does the publisher registry learn the delivery route?                 | In the Zernio slice that introduces the aggregator publish route (slice 3, `AggregatorPublishProvider`, `EnabledAggregatedPlatforms = {Facebook}`), in a publish-side PR; not "when a native platform is approved". The connector migration must not pre-build it.                                                                                                                                                                                                                                                                                                                                                                                                         |
| 8   | Is an identity-only `SocialSession` acceptable for aggregated accounts?    | Yes, per the Zernio spec; `SocialSessionService.OpenForRouteAsync` branches on the route before any credential read, builds it from the retained `aggregator_account_id` and never calls a connector.                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 9   | Can `UnimplementedSocialSessionAdapter` be deleted?                        | Yes, but not before the worker graph proves it: the real worker builder registers the real port first, yet the placeholder's own spec builds a partial worker composition and is the only test that pins worker resolution. PR 10 adds the `AppRoleComposition.Spec` worker assertion for `ISocialSessionService`/the handler, then deletes the placeholder, its spec and the `TryAddScoped`.                                                                                                                                                                                                                                                                              |
| 10  | Keep one `PUBLISHING_FAKE_PROVIDER` switch for connect and publish?        | Yes: the fakes implement every port of their network, so one switch covers connect, session and publish.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 11  | Does the front change?                                                     | No: same routes, bodies, status codes, problem keys and permissions; the pause/resume rules stay in the handlers (`ReconnectSocialAccountForTenant.ResumeQueueAsync:154-193`), the aggregator key flow is untouched; only the API internals move.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| 12  | The per-network result unions disappear from the ports; do we lose causes? | No: `Refused`/`Unreachable` keep the sanitised cause; provider policy outcomes (`QuotaExceeded`, `AccountMismatch`, `InvalidInstance`) stay service results.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 13  | Should `MastodonHostGuard` move into the adapter?                          | Keep it a shared pure helper called by the service; it validates user input before any network call and is also used by the handler tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 14  | Which guards must cover the new service files?                             | Both, and they are different guards. `Lib/Architecture/SocialAccountArchitecture.Spec.cs:42-73` hardcodes one path (`SocialAccountService.cs`) and checks `tenantId` use: enumerate `SocialAccountConnectionService.cs` there. The ambient-scope guard is `Data/DbContext/RequireTenantScope.Spec.cs:31-73`: it constructs `SocialAccountService` with `ICredentialProtector`/`IBlueskyClient` (`:31-36`) and lists its methods (`:62-68`), so PR 4/8 update that helper constructor (drop both), remove `ReconnectForTenantAsync`/`DisconnectForTenantAsync` from the list and add the new service's tenant methods. Red/green proof in the PR that creates each service. |
| 15  | The OAuth start PR is the riskiest (quota reservation race). Split it?     | Keep it one PR but land it behind the existing spec suite first; if the diff exceeds 600 lines, split into "service seam pass-through" + "move the logic".                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
