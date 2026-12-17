# Social accounts master key & boot canary

This guide covers the `SOCIAL_ACCOUNTS_MASTER_KEY` environment variable, the startup
witness/canary that guards it, and what is — and is not — verified on each process path.
It consolidates the C1-bis foundations shipped in #1239 plus the observability added in
#1284. Normative background: Epic C §4 (transparent failure causes) and
[`production-deployment-design.md`](../deployment/production-deployment-design.md)
(operations).

## The env var: `SOCIAL_ACCOUNTS_MASTER_KEY`

- **What it is:** a 32-byte AES-256-GCM key, generated with `openssl rand -base64 32`.
  Parsed once at startup by `AppEnvironment.ParseMasterKey`; base64-encoded in env.
- **Where it lives:** `.env.development` locally (template placeholder in
  `.env.example`); a Dokploy secret injected into **all three** deployed services —
  `publyapp-api`, `publyapp-worker`, and `publyapp-migrate` — in production.
- **Why it must be identical everywhere:** it protects the ASP.NET Data Protection key
  ring persisted to Postgres (`DataProtectionKeys`). That ring encrypts every stored
  social credential (`social_accounts.protected_credentials`). A key that differs between
  api and worker means one of them cannot decrypt what the other encrypted.
- **Loss impact:** with no key (or a wrong one) the API/worker refuse to start. Any stored
  token encrypted under a lost key becomes unrecoverable; accounts move through
  reconnection to recover (see the design doc's recovery notes).

## The boot canary (startup witness)

`SocialAccountsMasterKeyWitness.EnsureMasterKeyUsable(...)` runs at every real boot,
before any request or job is served:

1. **Parse contract** (always): the key must exist and be exactly 32 bytes.
2. **Canary round-trip** (real boot only): on first boot the witness encrypts a known
   sentinel under the current key and persists it beside the Data Protection key ring
   (`data_protection_keys`, row `social-accounts-master-key-canary`, via
   `PostgresKeyRingCanaryAdapter`). Every later boot decrypts that persisted blob.
   - Same key value → decrypt succeeds → boot proceeds.
   - Right size but wrong value → AES-GCM authentication fails → the process refuses to
     start with a plain-words cause explaining the mismatch and the recovery options
     (restore the original value for ALL services, or deliberately rotate).

The Data Protection key-ring repository must skip the canary row (`CanaryAwareKeyRingRepository`): the stock EF repository parses every row of that table as XML and fails on the canary blob.

A pure in-memory encrypt/decrypt round-trip could never catch a wrong-value key, which is
why the sentinel is persisted and re-decrypted instead.

### Success is logged (#1284)

When the canary round-trip passes at real boot, the witness logs one Information line:

```
Social accounts master-key canary PASSED: SOCIAL_ACCOUNTS_MASTER_KEY decrypts the persisted key-ring canary; credential protection is verified for this process.
```

Both boot paths (web host api/all and worker) emit it, so an operator scanning container
logs sees explicit proof the key works, not merely the absence of a crash. The fail-loud
refusal paths are unchanged and stay silent about success.

## What the OpenAPI generation path skips

`pnpm openapi:generate` maps the endpoint graph from a minimal host and writes
`apps/api/openapi.json`; it never calls `AppEnvironment.Initialize()` or the master-key
witness, so it needs **no `SOCIAL_ACCOUNTS_MASTER_KEY`**, no database and no key ring, and
logs no canary line. The xunit test host loads this assembly and runs `Main`, so it passes
`canaryStore: null` (`Program.IsTestHostProcess`): only the parse/size contract runs.
A plain `dotnet build` runs the same verb after Build, without booting the host, so do not
assume a green CI build or generation exercised the canary; only a real api/worker boot does.

## The test-only boot-log probe (#1309/#1319)

`CanaryBootLogProbe` (`apps/api/Lib/Diagnostics/CanaryBootLogProbe.cs`) is how the API
integration suite observes the canary pass line a REAL boot emits: the suite launches the
shipped assembly as a child process with `--emit-canary-boot-log`, and Main — after the
witness gate, before any host starts — dumps every captured log line and exits 0.

Because that exit ramp skips the host entirely (worker: no job engine; web api: no
socket), the argument is **hard-rejected unless it is explicitly opted into for tests**
(#1319): without `PUBLYAPP_TEST_BOOT_PROBE=1` (or `true`) in the environment, the process
exits with code **78** (EX_CONFIG) and a plain-words cause naming the flag, before any
configuration or database access. Any other flag value fails loud the same way.

- Deployment must never pass the argument and never set the variable.
  `CanaryProbeContainmentSpec` keeps Dockerfile / dokploy.yml / docker-compose /
  `.env.example` free of both, and keeps probe activation inside its single definition
  file.
- The refusal is intentionally independent of every other config value: a misconfigured
  container dies loudly at once instead of producing a clean-looking no-host outage.

## Mastodon connect (#2174)

Mastodon uses per-instance OAuth. There is no new secret and no new environment
variable: the OAuth redirect URI is `FRONT_URL` + `/tenant/settings/integrations`, so
**`FRONT_URL` must be the exact public https origin users reach** (Mastodon refuses a
non-https redirect on a real instance). The instance sends the browser back there with
`code` and `state`; the page completes the flow with `POST /social-accounts/mastodon/callback`
under the user's own session, so the single-use `state` is bound to tenant, user and
instance host (only its SHA-256 is stored, in `oauth_states`).

- PublyApp registers itself once per instance host (`oauth_app_registrations`, shared by
  tenants; the client secret is encrypted with the Mastodon credential purpose). Changing
  `FRONT_URL` re-registers on the next connect.
- The instance host a user types is SSRF-guarded (`MastodonHostGuard`): a plain public
  DNS name only, https only, every resolved address re-checked at connect time, no
  redirects followed.
- Access tokens do not expire; there is no refresh. A 401 at publish pauses the account
  for reconnect. Disconnect captures what the revoke needs, erases the stored credentials
  locally, then revokes the token on the instance best effort (a dead instance never
  blocks or fails the disconnect).
- On every connect/reconnect the instance's advertised limits are written to
  `social_accounts.capability_overrides` after validation (non-positive values dropped,
  absurd values clamped; see `CapabilityOverridesFactory`). They are also refreshed daily
  (see "Follow-ups" below).

### Follow-ups (#2186)

- **PKCE.** When the instance advertises `S256` in its OAuth server metadata
  (`/.well-known/oauth-authorization-server`, Mastodon 4.3+), the authorize URL carries a
  `code_challenge` and the token exchange a `code_verifier` (RFC 7636), on top of the stored
  client secret. The verifier is stored encrypted on the pending `oauth_states` row
  (`protected_code_verifier`). An instance that does not advertise it (older Mastodon,
  Pixelfed) is detected by the missing metadata and connects exactly as before, without
  PKCE; an unreachable metadata document counts as "no PKCE".
- **Daily limits refresh.** The `mastodon-instance-limits-refresh` system job (worker role,
  daily 04:45, seeded in `system_job_definitions`, allow-listed in `AppRoleComposition.Spec`)
  re-reads each connected server once per network and rewrites the capability overrides of
  its accounts. A server that cannot be read or advertises nothing usable keeps the last
  known limits; revoked accounts are skipped.
- **Default visibility.** `social_accounts.default_visibility` (`public` default, `unlisted`,
  `private`) is set with `PUT /social-accounts/{id}/visibility` (Mastodon and Pixelfed only;
  Bluesky and Discord are refused) and sent as `visibility` on every segment of a post or
  thread. Already published posts are not touched.
- **Reconnect must come back as the same account.** The front passes the account being
  reconnected as `socialAccountId` to `POST /social-accounts/mastodon/start`; the pending
  state remembers it. If the callback authenticates as a different Mastodon identity, the
  callback answers 422 `mastodon-reconnect-account-mismatch` (extensions `expectedHandle`,
  `actualHandle`, `provider`, `instanceHost`; never `instance`, which is the standard
  ProblemDetails member), nothing is linked, the other account's token is
  revoked, and the account being reconnected is untouched (still needing a reconnect, its
  scheduled posts still paused). The front asks the user to leave it or connect the other
  account as a new one. Never a silent switch.
- **App registration quota (L6).** Registering PublyApp on a server nobody registered on yet
  is a write on a stranger's server that any signed-in user can trigger, and the row is shared
  by every tenant. A tenant may register on at most
  `MastodonOAuthService.MaxNewHostRegistrationsPerTenant` (5) new servers per rolling
  `NewHostRegistrationWindow` (24 h); beyond it `start` answers 429
  `mastodon-registration-quota-exceeded` without contacting the server. A server that is
  already registered (by anyone) costs nothing, so reconnecting or sharing a popular server
  never counts. The count reads `oauth_app_registrations.registered_by_tenant_id` /
  `registered_at`, set when a row is first created.
- **Idempotency beyond about an hour (L2).** Mastodon keeps an `Idempotency-Key` for about
  an hour, so the key only de-duplicates a retry inside that window. `MastodonPublishProvider`
  therefore treats a resend as safe only up to `IdempotencyWindow` (50 minutes). Past it, an
  ambiguous write (transport failure or 5xx after the request left) is parked for the user
  (`NeedsReview`) instead of being resent, and a thread that already published some segments
  resumes after them from the segment-results journal (#2176, `publication_segment_results`),
  never from the instance. The journal, not the key, is what prevents a late duplicate; the
  window is pinned by `MastodonPublishProviderSpec`.
- **E2E fake.** With `PUBLISHING_FAKE_PROVIDER=true` (Development/Testing hosts only, same gate
  as the Bluesky fake) Mastodon and Pixelfed targets go to `FakeMastodonPublishAdapter`
  (deterministic status ids, records visibility, texts and images); everything else keeps the
  Bluesky fake.

## Failure playbook

| Log/symptom                                                                       | Meaning                                                                                         | Action                                                                                                                                                                                             |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SOCIAL_ACCOUNTS_MASTER_KEY is missing or empty ... will not start`               | Var absent/unset                                                                                | Set it (32-byte base64) on all three services                                                                                                                                                      |
| `has the wrong size (...)`                                                        | Not exactly 32 bytes                                                                            | Re-generate with `openssl rand -base64 32`                                                                                                                                                         |
| `does not match the master-key canary stored beside the Data Protection key ring` | Key VALUE differs from the one credentials were protected under                                 | Restore the original value on api+worker+migrate, or follow the deliberate rotation steps in the message (re-protect credentials, delete the stale canary row `social-accounts-master-key-canary`) |
| `--emit-canary-boot-log was refused: ... PUBLYAPP_TEST_BOOT_PROBE is not set.`    | The boot-log probe argument reached a normal/deployed boot; it is test-only (#1319)             | Remove the argument from the container command. The flag itself must never be set in deployment                                                                                                    |
| No canary PASSED line in logs after deploy                                        | Boot was refused earlier, OR you are looking at OpenAPI generation output (which never logs it) | Check the failing service's earlier log lines                                                                                                                                                      |

Related code: `apps/api/Modules/SocialAccounts/Infrastructure/SocialAccountsMasterKeyWitness.cs`
(+ its `*.Spec.cs` files, including `SocialAccountsMasterKeyBootLog.Spec.cs`), the call
sites in `apps/api/Program.cs`, and `AppEnvironment.ParseMasterKey`.
