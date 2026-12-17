# #2284 — Language switching across the app and e-mails (spec)

Date: 2026-12-02 · Issue: #2284 · Status: slice 1 (front) implemented; D1 and D3 decided by the owner on 07/12/2026, D2 and D4–D8 open, each with a recommendation.

## Goal

Let a person choose English or French once and have the whole product follow: every screen before and after sign-in, every
transactional e-mail, and every error the product shows them. A choice made in the user menu must survive a new browser, a
new machine and a cleared cookie because it is stored on the user, not only in `publyapp-locale`.

The issue reports three concrete symptoms on the live site: the login page is in English, the staff invitation e-mail is in
English, and `apps/api/Infrastructure/Messaging/Email` has no locale handling. This spec turns each into a slice with a test.

The six « Scope to define » bullets, kept verbatim so the answers below can be checked against them: (1) the existing
switcher works and is easy to find on auth pages, tenant space and staff space; (2) first-visit default: browser language or
a fixed default; (3) a language stored per user and restored at login, not only a cookie; (4) e-mails in the recipient's
language, and for an invitation the language chosen by the inviter or the default; (5) API error and validation messages in
the same language; (6) audit of hardcoded strings left outside i18n.

## Non-goals

- A third language. `SUPPORTED_LANGUAGES` stays `['en', 'fr']` (`packages/shared-ts/src/lib/i18n/shared.ts:3`); nothing here
  assumes otherwise, but nothing here builds for it.
- Translating the product's own content (tenant names, post text, page copy authored by users).
- Per-tenant UI theming or per-tenant copy overrides.
- Reworking the i18n namespace taxonomy: that is #906, still open (P2…Pn), and #2284 must not reopen its decisions.
- Machine translation of anything.
- Localising log lines, audit-log details or operator-facing diagnostics — those stay English.
- `apps/mobile` (v0, #2378) keeps its own `SecureStore` choice and French default (`language-storage.ts:3`, `index.ts:15`),
  ignores `users.language`, and is out of this audit.

## Today's code (worktree off `develop` 97bf6399; this record adds no code)

### Front i18n setup

- Two supported languages and the fallback `'en'` live in `packages/shared-ts/src/lib/i18n/shared.ts:3-5`; `LOCALE_LABELS`
  (`:11-14`) already renders each language in its own tongue, so a switcher never needs translated option labels.
- The catalogue is 15 namespaces × 2 languages (`packages/shared-ts/src/lib/i18n/json/`, 3 150 EN keys), one dynamic import
  per language and namespace (`packages/shared-ts/src/lib/i18n/backend.ts:34-71`). `common` and `response-message` are
  global; the rest are loaded per route from `staticData.i18nNamespaces`
  (`packages/shared-ts/src/lib/i18n/namespaces.ts:3-5`, `:20-38`).
- SSR: the root loader collects the namespaces of the matched route and asks a server function for `{ locale, resources }`
  (`apps/front/src/routes/__root.tsx:208-213` → `apps/front/src/server/i18n-locale.ts:48-56`). That server function resolves
  the locale from the cookie **only** (`:19-24`, re-exported in `apps/front/src/lib/i18n/server.ts:19-24`) and falls back to
  `'en'`.
- Client: the root loader prefers the cookie, then `document.documentElement.lang`
  (`apps/front/src/routes/__root.tsx:215-222`); `<html lang>` and `dir` come from that locale (`:763-765`). Zod's own
  messages are installed per language in `z.config(z.locales[locale]())` (`apps/front/src/lib/i18n/client.ts:31`), so
  **client-side form validation is already bilingual**; only server-authored text is not.
- `I18next` runs with `fallbackLng: false` (`apps/front/src/lib/i18n/react-i18n.ts:31-40`): a missing key renders the raw
  key, never an English sentence. That is why key parity matters
  (`packages/shared-ts/src/lib/i18n/response-message-parity.test.ts:10-33`) and why the `response-message` namespace is
  always loaded.

### The switcher: works where it exists, absent where the bug is seen

- `useSwitchLocale` (`apps/front/src/lib/hooks/use-switch-locale.ts:10-43`) wraps `switchLocale`
  (`apps/front/src/lib/i18n/locale-switch.ts:34-42`): write the cookie through a server function, broadcast to other tabs,
  then `router.invalidate()` so the root loader re-resolves and React rebuilds with the new language. It is single-flight
  (`:19-23`), tracks `isSwitching` (`:24`) and logs failures (`:29-33`).
- Cross-tab sync is real: `LOCALE_SYNC_CHANNEL` + `parseLocaleSyncMessage` (`locale-switch.ts:45-52`, receiver
  `apps/front/src/lib/tab-sync/tab-sync-listener.tsx:110`).
- It has **two** call sites, both behind a login or on the tenant picker:
  - the authed app shell user menu, as a `Language` sub-menu (`apps/front/src/components/app-shell/user-menu.tsx:113-146`),
    shared by the staff space and the tenant space;
  - the post-login tenant picker, a standalone icon button (`apps/front/src/layouts/simple-layout.tsx:37-81`, rendered at
    `:100`).
- It is **absent** from `AuthLayout` (`apps/front/src/layouts/auth-layout.tsx:32-89`), the single layout the root mounts for
  every auth surface (`apps/front/src/routes/__root.tsx:703-710`), and from the marketing header — the theme toggle sits at
  `apps/front/src/components/marketing/marketing-header.tsx:381` and `marketing-mobile-nav.tsx:134`, and no language control
  is next to it. The auth paths are `/login`, `/signup`, `/verify-email`, `/reset-password`, `/accept-invitation`
  (`apps/front/src/lib/auth/auth-paths.ts:7-13`). Consequence: a visitor cannot switch language before signing in, so a first
  visit on a French browser lands on an English login page — the reported bug.
- Existing proof the mechanism works: `apps/front/e2e/locale-switch.spec.ts:11-76` (menu switch flips `<html lang>` and copy,
  survives reload, flips a second tab), tagged `@i18n @806`.

### The `publyapp-locale` cookie

- Name: `${APP_ID}-locale` = `publyapp-locale` (`packages/shared-ts/src/lib/constants.ts:11`, `APP_ID` at `:4`) — written in
  the `login.ts` e2e helper too (`apps/front/e2e/helpers/login.ts:60-68`).
- Written only by `setLocale` (`apps/front/src/server/i18n-locale.ts:68-76`) with `path: '/'` and `maxAge: 30d`; read by SSR
  (`:20`), by the root loader client branch (`apps/front/src/routes/__root.tsx:215`) and by e2e helpers.
- The cookie is **not** tied to a session: logout clears the session cookie only
  (`apps/front/src/lib/server/session-actions.ts:251-278`), so a browser that already chose a language keeps it on the login
  page. The reported symptom is the first visit / a new browser, where no cookie exists and the fallback is `'en'`.
- `LOCALE_HEADER_KEY = 'X-PublyApp-Locale'` exists (`constants.ts:47`) but **nothing sends or reads it** — there is no
  API-side locale resolution anywhere (`grep` for `Accept-Language`, `RequestLocalization`, `IStringLocalizer`: zero hits in
  `apps/api`).

### Auth pages

- `/login` (`apps/front/src/routes/login.tsx:400`) declares `i18nNamespaces: ['auth']` and is fully translated; nothing about
  the page is hardcoded. There is simply no control to change language before authentication, and the SSR locale never leaves
  the cookie/`'en'` pair.
- The login server action (`apps/front/src/lib/server/session-actions.ts:74-113`) sets the session cookie and nothing else;
  the login response carries no language (`apps/api/Modules/Auth/Handlers/PasswordLogin.cs:57-62`, and
  `GetUserAuthDataResult` has no language either, `apps/api/Modules/Auth/Handlers/GetUserAuthData.cs:13-30`, `:74-80`).
- Server-side validation text is English and is displayed raw on this page: a 422's `fieldErrors.email[0]` is put straight
  into the form field (`apps/front/src/routes/login.tsx:174-189`). Those strings come from
  `apps/api/Lib/Validation/JsonElementRules.cs:83` ("Email is required"), `:97`, `:113`.
- `accept-invitation` is public and renders its brand copy from i18n (`apps/front/src/routes/accept-invitation.tsx:298-316`,
  built from `t('accept-invitation-brand-*')` and passed to the shared auth layout) but has no language control and no
  language hint from the invitation link (`AuthUtils.CreateAcceptInvitationUrl`,
  `apps/api/Modules/Auth/Utils/AuthUtils.cs:49-63`, carries only `token` and `id`).

### E-mails, now split by domain service (#2532)

- The split: `EmailService` is the single send path (`IEmailSender` port)
  (`apps/api/Infrastructure/Messaging/Email/EmailService.cs:3-35`), and three domain services render: `AuthEmailService`
  (verification, password reset, "verified"/"reset done" notifications, `AuthEmailService.cs:6-70`), `StaffEmailService`
  (staff invitation, joined notification, `StaffEmailService.cs:3-43`) and `TenantEmailService` (tenant invitation,
  `TenantEmailService.cs:3-36`). All four are singletons (`apps/api/Lib/ServiceRegistration.cs:230-233`).
- Every template is hardcoded English HTML in `EmailTemplates.cs` (137 lines): `TenantInvitation` `:23`, `StaffInvitation`
  `:45`, `PasswordReset` `:63`, `EmailVerificationWelcome` `:81`, `EmailVerificationRequest` `:99`, `StaffJoinedNotification`
  `:122`. Two more are built inline, outside `EmailTemplates`, in `AuthEmailService.cs:41-54` and `:57-70` — with a
  duplicated `_CreateHtmlLink` (`:19-22`). No locale parameter exists on any of them.
- Two producers must both carry a language:
  - the job path — `InvitationService.CreateTenantInvitationAsync` enqueues a job in the same transaction as the invitation
    (`apps/api/Modules/Invitations/Services/InvitationService.cs:323-333`), and the handler renders at execution time
    (`apps/api/Modules/Invitations/Jobs/TenantInvitationEmailJobHandler.cs:73-76`, `StaffInvitationEmailJobHandler.cs:66-69`)
    before the envelope is frozen into `email_prepared_sends` and resent byte-identically
    (`apps/api/Modules/Messaging/Jobs/EmailJobHandlerBase.cs:272-303`);
  - the legacy outbox — `TenantAsStaffService` writes an `InvitationEmailOutbox` row when a tenant is created with initial
    users (`apps/api/Modules/Tenants/Services/TenantAsStaffService.cs:864-869`), and `InvitationEmailOutboxDispatcher` sends
    it later (`InvitationEmailOutboxDispatcher.cs:191-212`). The row has `email`, `kind`, `tenant_name`, `token` and no
    language (`apps/api/Modules/Invitations/Entities/InvitationEmailOutbox.cs:38-110`).
- A third producer is the two auth e-mail jobs: their payloads carry only `UserId`
  (`apps/api/Modules/Auth/Jobs/AuthEmailJobs.cs:10-24`) and the handlers render at execution time
  (`EmailVerificationEmailJobHandler.cs:66-68`, `PasswordResetEmailJobHandler.cs:66-68`), so the request language has to be
  captured at enqueue as well (Language resolution, slice 3).
- The inviter is already stored: `Invitation.InvitedByUserId` (`apps/api/Modules/Invitations/Entities/Invitation.cs:54`), set
  by every factory (`:105`, `:135`, `:166`). So the inviter's language can be resolved at send time; this spec still writes
  the resolved value on the invitation (Data model) because a null-language inviter needs the request locale, and a pending
  invitation must not follow a later change to the inviter's language.
- Tenant-level locale already exists and is already editable, but is purely decorative: `tenants.default_locale`
  (`apps/api/Modules/Tenants/Entities/Tenant.cs:50`), validated as `'en' | 'fr' | null`
  (`apps/api/Modules/Tenants/Validation/TenantValidationRules.cs:120-167`), exposed in tenant settings
  (`apps/api/Modules/Settings/Handlers/Tenant/GetTenantSettingsForTenant.cs:78`) and rendered as a "Default locale" select
  (`apps/front/src/routes/authed/tenant/settings/_settings-general-regional-card.tsx:35-40`, the timezone select is
  `:41-46`). Nothing reads it to render anything.

### API validation and error messages

- The API has no localization pipeline: no `RequestLocalization`, no `Accept-Language`, no resource file. `SupportedLanguage`
  is a three-field constants class (`apps/api/Lib/SupportedLangage.cs:1-6`, note the typo in the class name) used only by
  permission seed translations (`apps/api/Modules/Tenants/Permissions/TenantPermissionsForStaff.cs:20-21`) — an existing
  precedent that per-language text lives in data, not in code.
- The intended contract is explicit: a problem carries a `translationKey` for the front plus a human `detail` for diagnostics
  (`apps/api/Lib/ProblemResults/AppProblemDetails.cs:13-46`), and `ApiResponse` documents `Message` as "usually in English
  for debugging" next to its `Key` (`apps/api/Lib/ApiResponse.cs:8-12`). `ResponseKeys.g.cs` (937 lines) is generated from
  `response-message.en.json` at build (`apps/api/PublyApp.Api.csproj:100-104`,
  `packages/scripts-cs/Commands/GenerateTranslationKeys.cs:39-55`).
- So the user-facing text is supposed to come from the front's `response-message` namespace (185 keys, EN/FR parity-tested).
  It often does not: `getFailureMessage` prefers the API's English `detail` whenever the translator returns nothing
  (`packages/shared-ts/src/lib/api-failure/to-api-failure.ts:344-352`), and the translator deliberately returns nothing for
  most keys (`apps/front/src/lib/i18n/use-response-message-translator.ts:14-29`, allow-list of 14, plus a few special cases).
  In a French UI a large share of API errors therefore still render an English sentence.
- Field-level validation has no keys at all: `ValidationProblemDetails.Errors` is `IDictionary<string, string[]>` of prose
  (`apps/api/Lib/ProblemResults/ValidationProblemDetails.cs:13-18`), filled from FluentValidation's `result.ToDictionary()`
  (`apps/api/Lib/Filters/ReqBodyValidationFilter.cs:42-47`) and from binding failures in `CustomExceptionHandler`
  (`apps/api/Lib/Extensions/CustomExceptionHandler.cs:79-112`, which already knows how to attach structured `extensions`,
  e.g. `maxBytes` at `:71-78`).
- Volume to localise, measured in this worktree (non-test files):
  - 234 `.WithMessage(...)` calls in 32 files (266 in 48 files including `*.Spec.cs` and `apps/api/Tests/**`), 79 of them in
    the single shared `apps/api/Lib/Validation/JsonElementRules.cs` (1 210 lines);
  - 538 `TypedProblems.*` call sites, 261 of them `BadRequest`;
  - 20 `ApiResponse.Create` messages;
  - 8 e-mail templates (6 + 2 inline).
- The front's own form validation never reaches those messages on the happy path: RHF + Zod reject first, with bilingual
  messages. The API's English prose surfaces mostly on the auth pages (no Zod equivalent for "this e-mail exists") and on
  server-enforced business rules.

### `docs/guides/languages.md` and the guides that actually cover i18n

- `docs/guides/languages.md` is **not** about natural languages: it is the owner rule that every program is C# or TypeScript
  (`.js`/`.mjs`/`.sh`/`.py` forbidden, shell allowed as one-line glue). Nothing in #2284 may cite it as i18n policy, and this
  work adds no program in another language.
- The real, still-thin documentation of product i18n is `docs/guides/architecture-details.md:106-136` (four bullet points:
  where the JSON lives, the generated C# keys, the three "namespaces" — note it still names `zod`, which is zod's own locale
  pack today, not a namespace) and `DESIGN.md:48-57` (copy rules, namespace mirroring). There is no guide on _language
  selection_, which is exactly what this spec defines; once D1–D8 are decided, the standing rule belongs in `DESIGN.md` +
  `docs/guides/architecture-details.md`, not in this record.

### Hardcoded strings audit — what is guarded, what is not

| Surface                                    | Guard today                                                                                                                                                                                                               | Gap                                                                                                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `apps/front/src` UI literals               | `no hardcoded English UI literal escapes t()` scans the whole tree (`apps/front/src/lib/i18n/key-coverage.test.ts:1757-1773`), with canaries for JSX text, attributes, template literals and concatenation (`:1187-1560`) | none known; tests are excluded by design                                                                                   |
| Key resolution                             | every `t('…')`/`i18nKey` literal must resolve in both bundles (`key-coverage.test.ts:1171+`); `response-message` EN/FR parity (`response-message-parity.test.ts:10-33`)                                                   | other namespaces have no per-namespace parity test — the coverage test catches missing FR keys only for keys actually used |
| `<Trans>`                                  | every production call site has a spec in `trans-render.guard.test.tsx`                                                                                                                                                    | none                                                                                                                       |
| `packages/shared-ts` source                | not scanned by the front guard (it starts at `apps/front/src`)                                                                                                                                                            | shared-ts has no user-visible literals today; worth stating                                                                |
| `apps/api` (validation, problems, e-mails) | **nothing**                                                                                                                                                                                                               | 234 + 538 + 8 strings, all English                                                                                         |

Conclusion for the audit item: the front is already guarded and no new bespoke guard is justified (the repo's bespoke-guard
admission rule forbids one without proof of need); the audit is the API inventory above, closed slice by slice, with the
remainder tracked in the follow-up list of slice 7.

## Scope to define — answers

### 1. The switcher works and is findable on auth, tenant and staff spaces

Verified working (user menu, tenant picker, cross-tab, e2e). Not findable where the bug is reported: no control on
`AuthLayout` or the marketing header.

- **RECOMMENDED:** one shared `useLanguageOptions()` hook and **two presenters** (the surfaces are different controls):
  `LanguageSwitchButton` (today's `simple-layout.tsx:37-81`) takes an `isAuthenticated` prop and forwards it to
  `useSwitchLocale`; mounted `false` in `AuthLayout`, `MarketingHeader` next to its theme toggle (`marketing-header.tsx:381`) and
  `MarketingMobileNav` (`:134`), `true` in `SimpleLayout` (the signed-in tenant picker, `tenantId: null`); plus the user-menu radio
  sub-menu (`components/app-shell/user-menu.tsx:113-146`) on the same hook. Four button mounts + one sub-menu, one source of state.
- **Alternative:** add the control to auth pages only; leaves the marketing header without a control (visitors see the
  browser-negotiated language but cannot change it there) and keeps two copies of the button.

### 2. First-visit default: browser language or a fixed default

- **RECOMMENDED:** browser language — `Accept-Language` on SSR, `navigator.languages` on the client, restricted to
  `SUPPORTED_LANGUAGES`, falling back to `'en'`; no cookie is written until the visitor picks a language, so the app keeps
  following the browser until then.
- **Alternative:** keep `'en'` as the fixed first-visit default; simplest, and the complaint (French visitor sees English)
  stays until they find the new switcher.

### 3. A language stored per user, restored at login

- **RECOMMENDED:** add a nullable `users.language` (see Data model) and **one authenticated write path**: a
  session-authenticated `PUT /account/language` — no tenant header, no staff/tenant scope authorization, so it serves both
  spaces — writes the column; `useSwitchLocale` (`apps/front/src/lib/hooks/use-switch-locale.ts:10-43`) calls it, then writes
  or clears the `publyapp-locale` cookie through `setLocale` (`apps/front/src/server/i18n-locale.ts:68-76`), extended to accept
  `null` and call `deleteCookie(LOCALE_COOKIE_KEY)` (today's validator rejects `null` and always `setCookie`s for 30 days), then
  invalidates the current-user query and the router.
  The user-menu sub-menu and the tenant profile select both call that hook: no second write path, no divergent cookie/column
  state. The login server action mirrors only a stored value into the cookie: stored non-null wins over a stale cookie;
  stored null writes nothing, so an auth-page cookie stays and a browser with no cookie keeps negotiating
  `Accept-Language` (D1 — no cookie is written without an explicit choice).
  `GetUserAuthDataResult` and `PasswordLoginResult` return the stored value.
- **Alternative:** keep the cookie only and never touch the schema; a user loses the choice on every new device and every
  cookie clear, which is the current complaint.

### 4. E-mails in the recipient's language; for an invitation, the inviter or the default

- **RECOMMENDED:** recipient's `users.language` → the tenant's `default_locale` when the mail is tenant-scoped → the language
  of the request that triggered it (`Accept-Language`, negotiated) → `'en'`; for an invitation the "recipient" is unknown, so
  resolve the **inviter's** `users.language` (`Invitation.InvitedByUserId`) → tenant `default_locale` for a tenant invitation
  → the request language → `'en'`. The resolved value is written once on the invitation (`Invitation.Language`, see Data
  model), so the job path and the legacy outbox render the same language without re-resolving, and a staff inviter who never
  chose a language still gets a French e-mail from a French browser instead of `'en'`.
- **Alternative:** for an invitation, always use the tenant `default_locale` (ignores the inviter's own language); one less
  lookup, and a French inviter in an English-default tenant sends an English invitation, which is the symptom reported.

### 5. API error and validation messages in the same language

- **RECOMMENDED:** keep the existing split of responsibility — the API returns keys/codes, the front renders text — and close
  the two leaks without losing specificity: (a) 422 field errors gain an additive, closed-set `errorCodes` map (`code` +
  `args`) that the front translates; `errors` prose stays as the English/debug fallback. This ships first (slice 5). (b) a
  problem's `translationKey` replaces the English `detail` **only for keys whose translation is at least as specific** (the
  existing `AS_INFORMATIVE_AS_DETAIL` allow-list, `apps/front/src/lib/i18n/use-response-message-translator.ts:14-29`,
  extended key by key with structured `extensions`); every other key keeps the `detail`, because the owner's
  transparent-failure rule forbids replacing a named limit or destination with a bare status. Slice 6 converts keys one at a
  time, each with its own test; it never removes the fallback for an unconverted key.
- **Alternative:** localise server-side — the API reads the locale from a header (`LOCALE_HEADER_KEY`, already defined and
  unused) and renders `detail`/`errors` itself from a second catalogue; rejected for v1 because it duplicates the 185
  response-message keys into C# and does not touch the 538 bespoke `detail` strings anyway.

### 6. Audit of hardcoded strings left outside i18n

- **RECOMMENDED:** treat the inventory above as the audit: front is guarded (no work), API is the gap (234 validator
  messages, 538 problem sites, 8 e-mail templates, 20 response messages); close it slice by slice, highest-traffic first
  (auth pages, invitations), and track the remainder as a checklist in slice 7 — no new bespoke guard (the admission rule
  forbids one).
- **Alternative:** add an xunit architecture test forbidding a string literal in `TypedProblems.*`/`WithMessage`; it would
  fail on 774 existing sites, needs a large allow-list, and does not prove anything a reviewer cannot see in the diff.

## Data model

All migrations are expand-only; the contract (cleanup) step is not part of this work.

1. **`users.language`** (new column, `AddUserLanguage`): `text null`, with a **new** check constraint `CK_User_Language`
   (`language IS NULL OR language IN ('en','fr')`). Nullable on purpose: `null` means "never chose"; the UI then follows the
   cookie then the browser, while e-mails follow the tenant default then `'en'` (the UI never reads the tenant default — see
   "Language resolution"). A non-null default would freeze every existing user to English and destroy that information. No
   backfill. No index (never filtered on). Entity/config to touch: `apps/api/Modules/Users/Entities/User.cs:13-64`,
   `UserConfiguration.cs:8-17`.
2. **`tenants.default_locale`** — **no change**. It already exists, is validated and is edited in tenant settings; this work
   gives it its first reader, as the **e-mail** fallback only. It is not exposed to the front and never drives the UI, so a
   tenant admin changing it cannot flip a member's interface. It remains nullable = "no tenant default".
3. **`invitations.language`** (new column, `AddInvitationLanguage`): `text null`, with `CK_Invitation_Language`, resolved and
   written at invitation creation from the inviter → tenant default → request `Accept-Language` → `'en'`. It records the
   invitation's own fact ("the language this invitation was written in"), so a later change to the inviter's language does
   not rewrite a pending invitation; both the job handler and the outbox dispatcher read it. Nullable for invitations created
   before this change: at send time they resolve from the inviter, then the tenant default, then `'en'`.
4. **`invitation_email_outbox`** — **no change**. The row already links to its invitation (`InvitationEmailOutbox.cs:52-59`);
   the dispatcher reads `Invitation.Language`. A legacy row without a link has no inviter or tenant, so it falls back to
   `'en'` and logs the sanitised reason instead of throwing; a pre-rollout check counts pending `invitation_id IS NULL` rows
   (expected 0) and the dispatcher spec seeds one to pin the fallback.
5. **No new table** for supported languages: the closed set stays in code (`packages/shared-ts/src/lib/i18n/shared.ts:3`,
   `apps/api/Lib/SupportedLangage.cs:1-6`). A table would be a third source of truth with no reader.
6. **Wire additions** (additive, no breaking change): `language` on `GetUserAuthDataResult`, `PasswordLoginResult` and
   `AccountProfileResult` (read); the `PUT /account/language` body `{ language: string | null }` (write, `null` clears);
   `errorCodes` alongside `errors` on 422 problem bodies. The existing `PATCH /account/profile` body does **not** gain a
   language field: that endpoint is not the write path, and a field it silently ignored would be worse than none.

## Language resolution: one order, one place

Two resolvers, one per side — a pure function on the front, a small service on the API — so no call site invents its own
order.

**UI (front), highest priority first:**

1. the signed-in user's stored `users.language` (authoritative; returned by the current-user query and the login response);
2. the explicit `publyapp-locale` cookie (anonymous visitor, and the fast path until the current-user query resolves);
3. the browser — `Accept-Language` on SSR, `navigator.languages` on the client;
4. `'en'`.

The tenant default is **not** in this list: the front never receives it, and the UI must not change because a tenant admin
edits a setting. Steps 1–2 are kept in sync by the single write path (slice 2), so a stored value never fights a stale
cookie; on login a stored value overwrites the cookie, while a null stored value writes nothing (an auth-page cookie stays;
with no cookie the browser keeps negotiating `Accept-Language`). A first visit has no cookie, so the browser wins.

**E-mail (API), highest priority first:**

| Mail                                                                                           | 1                                         | 2                                               | 3                                               | 4                                                  |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------- | ----------------------------------------------- | ----------------------------------------------- | -------------------------------------------------- |
| auth job (`email.verify.v1`, `email.password-reset.v1`), rendered at execution with no request | `users.language`, reloaded by the handler | — (user-scoped: no single tenant)               | the language captured in the payload at enqueue | `'en'`                                             |
| notification sent from a request (staff joined, verified/reset done)                           | `users.language`                          | `tenant.default_locale` when tenant-scoped      | request `Accept-Language`                       | `'en'`                                             |
| invitation (tenant or staff), written to `Invitation.Language` at creation                     | inviter's `users.language`                | `tenant.default_locale` for a tenant invitation | request `Accept-Language`                       | `'en'`                                             |
| unknown recipient (password reset on an unregistered address)                                  | —                                         | —                                               | —                                               | `'en'` (the response must not reveal registration) |

The two auth jobs are the case that needs a payload field: their payloads carry only `UserId`
(`apps/api/Modules/Auth/Jobs/AuthEmailJobs.cs:10-24`) and render at execution time
(`EmailVerificationEmailJobHandler.cs:66-68`, `PasswordResetEmailJobHandler.cs:66-68`), so `users.language` is still
authoritative, but step 3 cannot be renegotiated with no request. The enqueuing caller captures the negotiated request
language in `VerifyEmailPayload.Language` / `PasswordResetEmailPayload.Language` (the handlers pass the negotiated header
into `VerifyEmailRequestService.cs:77`, `PasswordResetService.cs:83` and `CreateStaffUserService.cs:104` — slice 3), and
the handler passes it to the renderer as `user.Language
?? payload.Language ?? 'en'`. A null-language French signup (no tenant) or a staff user who never chose therefore gets
French, not English.

The resolution is a small scoped service in the API (`ILanguageResolver`) that reads `DbContext`. The e-mail services stay
singletons and receive an explicit `string language` validated against `SupportedLanguage.All` (a constants holder, not an
enum — introduce one only if needed). E-mail rendering never queries the database (ports-and-adapters: the renderer is pure);
the `Task.Run` notifications resolve the language before the task and pass it in (slice 3).

## Delivery: small ordered slices (each ≤ 600 non-test lines)

Every slice ships alone, is demo-able, and leaves the product consistent. Tests listed are the ones the slice adds or
extends.

### Slice 1 — One switcher everywhere, browser first-visit, no schema change

Extract `useLanguageOptions()` + `LanguageSwitchButton` into `apps/front/src/components/i18n/language-switch.tsx`; mount the
button in `AuthLayout` and next to the theme toggle in `MarketingHeader` (`marketing-header.tsx:381`) and
`MarketingMobileNav` (`:134`); keep `SimpleLayout` on it (`isAuthenticated: true`); refactor the user-menu radio sub-menu onto the same hook
(`components/app-shell/user-menu.tsx:113-146`). Add `negotiateLanguage(acceptLanguage)` next to `SUPPORTED_LANGUAGES` in
shared-ts (no new dependency; parse the q-values of `fr-CA,fr;q=0.9,en;q=0.8`). Server: `loadI18nForRequest` tries cookie →
`getRequestHeader('accept-language')` → `'en'` (`server/i18n-locale.ts:48-56`). The same negotiation must feed the injected
SEO/analytics locale: `apps/front/src/server.ts:41-43` resolves it cookie-only today (`:155`, `:233`), so on a first French
visit with no cookie the body is French while `<title>`, description and `og:locale` are English (`:248-255`). Extract one
`negotiateLocale(cookieHeader, acceptLanguage)` in `lib/i18n/server.ts` and call it from both `loadI18nForRequest` and
`server.ts`. Client: cookie → `document.documentElement.lang` → `navigator.languages` → `'en'` (`routes/__root.tsx:215-222`).
No cookie is written on this path.

Tests: `negotiate.test.ts` (region tag, q-values, `*`, malformed header, unknown language); `language-switch.test.tsx` (both
presenters render both labels, call the same switch, disable while switching; an anonymous auth-page mount sends no PUT, a
signed-in tenant-picker mount sends it); `marketing-header.test.tsx` / `marketing-mobile-nav.test.tsx` (control present and
flips); layout tests updated (`auth-layout.test.tsx`, `simple-layout.test.tsx:23-40`); e2e
additions to `apps/front/e2e/locale-switch.spec.ts`: login page has the control and flips to FR, the marketing header has it,
and a fresh context with `Accept-Language: fr-FR` renders `/login` in French with no cookie; that fresh context also asserts
the French `<title>` and `og:locale` in `apps/front/e2e/seo.spec.ts` (which already pins the English tags). ~220 non-test
lines.

### Slice 2 — `users.language`: column, one write path, restore at login

Migration `AddUserLanguage` (+ `CK_User_Language`); `User.Language`; `language` on `GetUserAuthDataResult`,
`PasswordLoginResult` and `AccountProfileResult`. New session-authenticated `PUT /account/language` (mapped once for staff
and tenant in a small `MapAccountEndpointsForAuthenticated()` group in `Program.cs`, rate-limited exactly like the existing
groups — `.RequireRateLimiting(ApiRateLimitPolicies.AuthenticatedDefault)` plus a 429 `ProducesAppProblem`
(`Program.cs:304-325`); a group without it makes `ValidateEndpointRateLimitCoverage()` throw at startup, `Program.cs:395` —
and otherwise session header + session authentication only, no tenant header, no scope authorization) with a `string?` body
(`null` clears), a validator sharing the allowed-values predicate extracted from `TenantValidationRules.cs:120-167` into
`LocaleValidationRules`, and a scoped `UpdateUserLanguageAsync` on a small `IUserLanguageService` (loads `User` by id, no
tenant membership, so staff and tenant users share it). Thread `Language` through `AccountProfileData`
(`AccountProfileService.cs:25-31`) — set in the service mapper `AccountProfileService._ToResult` (`:144-152`), the only
builder of that record — and through the two handler mappers that build the wire `AccountProfileResult`
(`GetAccountProfileForTenant.cs:65-73`, `UpdateAccountProfileForTenant.cs:181-189`) for display; `UpdateAccountProfileArgs`
and the PATCH service deliberately do **not** gain it, so no field is accepted and ignored.

`useSwitchLocale` (`lib/hooks/use-switch-locale.ts:10-43`) becomes the single write path with two optional arguments,
`tenantId: string | null` and `isAuthenticated: boolean` (the user menu and tenant profile pass `true`; the shared
`LanguageSwitchButton` forwards its own `isAuthenticated` prop — `false` on auth/marketing, `true` with `tenantId: null` on
`SimpleLayout`): when authenticated it patches `PUT /account/language`, then writes or clears the locale cookie through the
extended `setLocale` (`switchLocale`/`SetLocaleFn` accept `SupportedLanguage | null`), then invalidates the current-user query
and `router.invalidate()`, and invalidates the account-profile query only when `tenantId` is non-null
(`invalidateAccountProfileQuery(queryClient, tenantId)` takes a required `string`, `lib/query/tenant-account-profile.ts:180`;
callers outside the tenant scope pass `null`, the same boundary `useResolvedWorkspaceTenantId` documents for the tenant-only
picker query, `lib/query/tenants-for-picker.ts:77-99`). `router.invalidate()` alone does not refetch an observed react-query entry. The
user-menu sub-menu (shared by the staff and tenant shells) passes no `tenantId`; the standalone language select on the
tenant profile page (`routes/authed/tenant/account/profile.tsx`, outside the identity form) passes its resolved `tenantId`.
Both call it. That select binds to the stored `profile.language` from `useAccountProfileQuery` (`:75`), not to
`i18n.resolvedLanguage` (today's read-only display, `:82-84`), and offers an explicit "Automatic (browser)" option for
`null` (new `account:language-auto` key in both bundles). Choosing "Automatic" writes `null`, deletes the locale cookie and
broadcasts `{ locale: null }`; `parseLocaleSyncMessage` distinguishes that valid clear from an invalid payload, so other tabs
re-resolve and the browser negotiates again.
The login server action mirrors only a stored value into the locale cookie: stored non-null overwrites the cookie; stored
null writes nothing, so an auth-page cookie stays and a browser with no cookie keeps negotiating `Accept-Language`
(`session-actions.ts:74-113`). On boot, once the current-user query resolves, a stored value that differs from the cookie is
applied and the cookie corrected; the cookie stays the SSR fast path. Regression test: a null-language login with
`Accept-Language: fr` leaves `publyapp-locale` absent and a later browser-language change is followed.
`just build-api && just generate-client`, commit the `packages/client-ts` diff (excluded from the cap) and extend the
contract spec.

Tests: migration expand/contract gate (`just ci-migration-expand-contract`); endpoint specs for set / clear / invalid value /
unauthenticated, and a staff session setting its language (the tenant-scoped profile route is not used); the rate-limit
coverage spec for the new session-only group (`EndpointRateLimitAssignments.Spec.cs`); profile GET carries `language`;
`PasswordLogin` and `GetUserAuthData` specs asserting the field; front vitest for the standalone select bound to the
invalidated profile query (a stale value is replaced after the PUT, `null` shows the automatic option, and `publyapp-locale`
is absent afterwards); hook tests for the
staff space (switch updates cookie and current-user query, never calls `invalidateAccountProfileQuery`) and an anonymous
auth-page switch (no PUT, cookie only); e2e: choose FR in
the user menu in one context, then log in from a **fresh context with no cookie** → `<html lang="fr">` (the new-browser case
the column exists for), plus a second e2e for the profile select. Impersonation sessions (no password) are a follow-up. ~360
non-test lines.

### Slice 3 — E-mail language: catalogue, plumbing, invitation language, all eight templates

`apps/api/Localization/email.en.json` + `email.fr.json` (new, email-only copy; not a front namespace, so the front bundle
never grows) with a small `EmailMessageCatalog` singleton loading both embedded resources; add the two `<EmbeddedResource
Include="Localization/email.*.json" …>` entries next to the existing role-icons resource in
`apps/api/PublyApp.Api.csproj:60-65` (without them the catalogue loads nothing), plus a parity spec (same keys, same
placeholders, non-empty values, and both resources actually load). `EmailTemplates` gains an explicit `string language`
parameter for all six templates; the two inline templates in `AuthEmailService.cs:41-70` move into `EmailTemplates` (killing
the duplicated `_CreateHtmlLink`, `AuthEmailService.cs:19-22`). `IStaffEmailService` / `ITenantEmailService` /
`IAuthEmailService` methods gain an explicit `string language`; `ILanguageResolver` resolves it.

The two auth jobs carry their own language instead of resolving a request they no longer have: `VerifyEmailPayload` and
`PasswordResetEmailPayload` gain `string? Language` — **not** `required`, so a payload queued before the deploy still
deserializes instead of throwing through `JobJson.Deserialize` (`Infrastructure/Jobs/JobJson.cs:30-42`, a
`PermanentFailure`). All three producers take the negotiated request language explicitly: `IVerifyEmailRequestService.RequestAsync`
and `IPasswordResetService.RequestAsync` gain a `string language` argument passed by their handlers
(`VerifyEmailRequest.cs`, `RequestPasswordReset.cs`), and `CreateStaffUserArgs` gains it from `CreateStaffUser`; each handler
negotiates `Accept-Language` with the same pure logic as the front (one C# `LanguageNegotiator.Negotiate`, mirroring the
shared-ts `negotiateLanguage`) and falls back to `'en'`. Both job handlers render with
`user.Language ?? payload.Language ?? 'en'` (`EmailVerificationEmailJobHandler.cs:66-68`,
`PasswordResetEmailJobHandler.cs:66-68`), so a null-language French user gets French and a stored language still wins.

Migration `AddInvitationLanguage` (+ `CK_Invitation_Language`): `Invitation.Language`, written at creation by the caller that
resolves the inviter's language (the factories `Invitation.CreateTenantInvitationWithRoles` /
`CreateStaffInvitationWithRoles`, called from `InvitationService.cs:247,311,518` and `TenantAsStaffService.cs:850`), with the
negotiated request `Accept-Language` passed in the args. Both job handlers and the outbox dispatcher read
`Invitation.Language` and, only for a null value (old rows), load `Tenant` and resolve from the inviter/tenant before falling
back to `'en'`. A row whose `InvitationId` is null has no inviter or tenant: fall back to `'en'`, log the sanitised reason,
never throw; the pre-rollout count of pending rows with `invitation_id IS NULL` (expected 0) joins the migration checklist.

The three fire-and-forget notification sends resolve the language **before** `Task.Run` and pass it to the service method —
`CheckEmailVerificationToken.cs:89-92`, `ResetPassword.cs:160-163`, `CreateStaffUser.cs:158-161` — so the singleton e-mail
service never holds a scoped `DbContext` resolver.

Tests: catalogue parity + placeholder-set equality + both-resource load; renderer spec per template × language (subject and
body contain the localized sentence, the link is unchanged); `ILanguageResolver` spec (user wins, tenant fallback, request
fallback, null → `'en'`, unknown user → `'en'`); invitation factory spec (language written); `VerifyEmailRequestService` /
`PasswordResetService` / `CreateStaffUser` specs asserting the payload carries the negotiated language (French request →
`fr`); both auth job-handler specs (a French payload with a null-language user renders French; a stored `en` wins over the
payload's `fr`); job-handler spec for a French inviter in an English-default tenant; a null-language staff inviter with
`Accept-Language: fr-FR` (French e-mail, not `'en'`); outbox dispatcher spec for the same plus a null-`InvitationId` row; a
legacy-payload spec (the pre-deploy JSON `{"userId":"…"}` deserializes with `Language == null` and renders `'en'`); one
spec per `Task.Run` call site; a spec proving the frozen `email_prepared_sends` row is re-sent byte-identically after a
language change. ~520 non-test lines — split into 3a (catalogue + auth/staff notifications + resolver + the two auth job
payloads) and 3b (invitation language + both producers) if the diff exceeds the cap.

### Slice 4 — Every transactional e-mail link carries the language

`AuthUtils`' front URL builders gain a `language` argument and append `lang`: `CreateAcceptInvitationUrl` (`:49-63`),
`CreateVerificationUrl` (`:9-23`), `CreateResetPasswordUrl` (`:25-39`) and `GetFrontendLoginPageUrl` (`:41-47`, the two
notification links in `AuthEmailService.cs:41-70`). Every template passes the resolved language. Two non-test handlers call
the builders directly and are part of this slice: `GetVerificationLink.cs:80` (`CreateVerificationUrl`, staff link
generator) and `CheckEmailVerificationToken.cs:86` (`CreateResetPasswordUrl`, the post-verification redirect); both already
load the `User`, so they pass `user.Language ?? 'en'` — a required parameter would break the build at both sites, and an
optional one would leave the French redirect without `lang`. `/login`,
`/accept-invitation`, `/verify-email` and `/reset-password` accept an optional `lang` search param and use it for that render
only: `loadI18nForRequest` gains an optional `lang` input used ahead of the cookie and the header for that request, passed by
the root loader from `location.searchStr` (`apps/front/src/routes/__root.tsx:186,208-213`); `/login` has no `validateSearch`
today (`apps/front/src/routes/login.tsx:398-403`). An unsupported value is ignored. The same `lang` must reach the
SEO/analytics locale: `resolveLocaleFromRequest` (`apps/front/src/server.ts:41-43`, cookie only) feeds `injectSeoMarkup`
(`:233-255`), and `/login` is indexable (`:78-85`), so `server.ts` reads a valid `lang` from `ctx.request.url` and passes it
to `negotiateLocale` ahead of the cookie and `Accept-Language` for that request — otherwise `/login?lang=fr` renders a French
body under an English `<title>`, description and `og:locale`. **No cookie is written on this path:**
the landing page is a one-request render, and the cookie stays the explicit 30-day choice of D1, so a French e-mail opened
once on an English device does not pin that browser to French. A staff invitation link obtained through
`GetStaffInvitationLink` (`apps/api/Modules/Invitations/Handlers/Staff/GetStaffInvitationLink.cs:46`) passes the same
resolved language.

Tests: URL builder spec (`lang` present and supported, existing `token`/`id` untouched, invalid ignored); both direct
handler call sites carry `lang`; page tests for `?lang=fr` (French copy and `html lang`) on all four pages, a cookie absent
after the render, and an invalid `lang`; `/login?lang=fr` on an English browser asserts the French `<title>` and `og:locale`
(extend `apps/front/e2e/seo.spec.ts`); e2e:
open a generated French invitation link, a French reset link and the notification's French login link in an English browser
and read the page in French. ~130 non-test lines.

### Slice 5 — API validation: additive `errorCodes`

`ValidationProblemDetails` gains `ErrorCodes: IDictionary<string, ErrorCode[]>` where `ErrorCode = { code, args }`, a closed
set derived from the 79 shared rule messages (~20 codes: `required`, `not-a-string`, `too-long`, `invalid-email`,
`invalid-password`, `not-a-guid`, `out-of-range`, `invalid-enum`, `unknown-field`, …). `JsonElementRules`, the two request
filters (`ReqBodyValidationFilter`, `ReqQueryValidationFilter`) and `CustomExceptionHandler`'s binding branches fill it next
to the existing `errors` (which stays, unchanged, as the English/debug fallback). Front: `ValidationFailure` gains
`fieldErrorCodes` (`packages/shared-ts/src/lib/api-failure/types.ts:16-24`) parsed next to `fieldErrors` in
`toValidationFailure` (`packages/shared-ts/src/lib/api-failure/to-api-failure.ts:200-228`), and one
`translateFieldErrors(failure, translate)` next to `getFailureMessage` (`:347`) resolves each field: a mapped code renders
its localized specific text, while an absent map (an older API) or an unmapped code keeps that field's `errors` prose —
English is better than a non-specific "Invalid value". Consumers switch to that helper instead of reading
`failure.fieldErrors` directly, so the code→text table lives once: the login form (`apps/front/src/routes/login.tsx:174-189`)
first, then the other non-test consumers (25 files touch `fieldErrors`, parser included, e.g.
`apps/front/src/lib/roles/role-edit-details-save-failure.ts:47-63`,
`apps/front/src/routes/authed/staff/invitations/new.tsx:272`). `just build-api && just generate-client`, commit the
`packages/client-ts` diff (excluded from the cap) and add a contract spec.

Tests: one spec per shared rule asserting code + args; filter specs asserting the map is present and mirrors `errors` keys;
front unit tests per code; login 422 in French (field message in French); specs that an absent `errorCodes` map and an
unmapped code both keep the per-field `errors` prose (never a generic localized message), and that a mapped code wins and is
localized. ~340 non-test lines.

### Slice 6 — API problem details: extend the key allow-list, never blanket-replace the detail

Keep today's gate: `useResponseMessageTranslator` resolves a problem's `translationKey` only for the keys on
`AS_INFORMATIVE_AS_DETAIL` (`apps/front/src/lib/i18n/use-response-message-translator.ts:14-29`), and every other key keeps
the API's English `detail` in every language. The 14 current entries are the proven set; the four structured builders already
in place (`publish-rendition-invalid`, `post-segment-blank`, the too-large pair) show how a key gets the arguments it needs.
This slice extends the set one key at a time: the candidates are the remaining `response-message` keys, each judged against
its English `detail`, and a key is added only when the French translation names the same specifics (limit, destination,
segment), with its `extensions` added server-side where missing. Accepted keys are listed in the PR description; an
unconverted key never loses its detail, and slice 5 lands first so field errors are localized, or keep their specific prose,
without waiting for it.

Tests: `to-api-failure` unit tests per failure kind (converted key wins over `detail`, unconverted key keeps `detail`,
English unchanged); one translator test per added key asserting the arguments (limit/destination/segment) actually appear;
`login.test.tsx` / one mutation-flow test proving a French 400 with a converted key shows the French specifics. ~120 non-test
lines.

### Slice 7 — Audit closure (no code in the first PR)

Convert the remaining bespoke handler messages and problem `detail`s to codes/keys, highest traffic first, one PR per domain;
each PR shrinks the inventory. The inventory table above is the working checklist; the follow-up list lives in the issue, not
in a new guard.

## What .NET 11 brings (#2325) — noted, not depended on

#2325 lists, among the post-migration follow-ups, "Minimal APIs: async validation, binding-failure filters, localized
validation messages (helps #2284)". Treat it as an accelerator, never a dependency:

- It localizes **framework-generated** validation (binding and DataAnnotations), i.e. exactly the `Body`/`TimeZone` 422s
  `CustomExceptionHandler` builds by hand today (`CustomExceptionHandler.cs:79-112`). Adopting it later would delete that
  hand-built branch.
- It does **not** translate FluentValidation `.WithMessage` (234 sites) nor `TypedProblems` `detail` (538 sites), which are
  our own strings; the front-owns-text design above therefore stays valid after the migration.
- The migration itself is gated by Npgsql/EF/Aspire/`aspnet:11.0` releases and by the OpenAPI 3.x work (#2325, blockers). No
  slice here waits for it: if #2325 lands first, slice 5 simply keeps its `errorCodes` for our rules and drops the
  binding-failure special case.

## Owner decisions needed

Each line is a yes/no ratification; the recommendation is the first clause.

- **D1 — first-visit default (DECIDED, owner, 07/12/2026):** browser language, no cookie until an explicit choice. (Alt: fixed `en`.)
- **D2 — persistence and write path:** `users.language`, nullable, written by one session-authenticated `PUT /account/language` used by staff and tenant users, cookie kept in sync. (Alt: cookie only.)
- **D3 — switcher placement (DECIDED, owner, 07/12/2026):** one hook, a button in the auth layout, public site header and mobile nav (including the landing page header) and tenant picker, plus the existing user-menu sub-menu. (Alt: auth pages only.)
- **D4 — invitation e-mail language:** inviter's stored language → tenant `default_locale` → request `Accept-Language` → `en`, written once on the invitation. (Alt: tenant default only.)
- **D5 — e-mail landing pages:** carry `?lang` in every transactional e-mail link (invitation, verification, reset, login) and honour it for that render only — body and SEO tags — never by writing the cookie. (Alt: landing pages follow the browser only.)
- **D6 — API text:** keys/codes are the user-facing channel; the API never needs a locale header. (Alt: server-side localisation from a header; later, if ever.)
- **D7 — validation messages:** additive `errorCodes` + `args` on 422 bodies, `errors` prose kept as debug. (Alt: one translation key per sentence, 234 catalogue entries.)
- **D8 — no backfill:** existing users keep `language = null`; their UI follows the cookie then the browser, their e-mails the tenant default, until they choose. (Alt: store an inferred choice at login.)

## Risks and open points

- **Two e-mail producers.** The job path and the legacy outbox both render the same two domain services; both read
  `Invitation.Language`, and a row with no invitation link falls back to `'en'`.
- **Frozen envelopes.** `email_prepared_sends` is re-sent byte-identically (`EmailJobHandlerBase.cs:272-303`), so a language
  change after enqueue never rewrites an already-prepared mail — intended, since the language is resolved once at invitation
  creation.
- **`fallbackLng: false`.** Any new key must land in both bundles in the same PR, or the raw key is shown; only
  `response-message` has a parity test today.
- **The cookie is per browser, the column is per user.** The single write path keeps them in sync on the device that
  switches; another device converges at its next login, never mid-session. On a shared browser, a visitor with no stored
  language inherits the previous visitor's cookie until they switch or pick "Automatic"; accepted for v1 (the cookie is
  written only by an explicit switch, lives 30 days, and is not a fingerprint; login never derives one from
  `Accept-Language`).
- **`docs/guides/languages.md` is a false friend** (programming languages). The standing i18n rule this spec produces belongs
  in `DESIGN.md` and `docs/guides/architecture-details.md`.
- **Slice 6 trades detail for language, key by key.** A key is converted only when its French translation names the same
  specifics as the detail (limit, destination, segment); every other key keeps the detail, so the transparent-failure rule is
  never traded for a generic sentence.
- **The tenant default is tenant-admin data, for e-mails only.** It changes the language of e-mails to members who never
  chose one; the UI never reads it, so a French-default tenant on an English browser gets an English UI and French e-mails
  until the member chooses — accepted.
- **Estimate risk on slice 5.** The ~20-code collapse is a design bet on the shared rules; if bespoke messages turn out to
  need most of the codes, the slice splits per domain instead.
