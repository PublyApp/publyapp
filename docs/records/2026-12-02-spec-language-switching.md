# #2284 — Language switching across the app and e-mails (spec)

Date: 2026-12-02 · Issue: #2284 · Status: proposals; owner decisions D1–D8 open, each with a recommendation. No code changed.

## Goal

Let a person choose English or French once and have the whole product follow: every screen
before and after sign-in, every transactional e-mail, and every error the product shows them.
A choice made in the user menu must survive a new browser, a new machine and a cleared cookie
because it is stored on the user, not only in `publyapp-locale`.

The issue reports three concrete symptoms on the live site: the login page is in English, the
staff invitation e-mail is in English, and `apps/api/Infrastructure/Messaging/Email` has no
locale handling. This spec turns each into a slice with a test.

The six « Scope to define » bullets, kept verbatim so the answers below can be checked against
them: (1) the existing switcher works and is easy to find on auth pages, tenant space and staff
space; (2) first-visit default: browser language or a fixed default; (3) a language stored per
user and restored at login, not only a cookie; (4) e-mails in the recipient's language, and for
an invitation the language chosen by the inviter or the default; (5) API error and validation
messages in the same language; (6) audit of hardcoded strings left outside i18n.

## Non-goals

- A third language. `SUPPORTED_LANGUAGES` stays `['en', 'fr']`
  (`packages/shared-ts/src/lib/i18n/shared.ts:3`); nothing here assumes otherwise, but nothing
  here builds for it.
- Translating the product's own content (tenant names, post text, page copy authored by users).
- Per-tenant UI theming or per-tenant copy overrides.
- Reworking the i18n namespace taxonomy: that is #906, still open (P2…Pn), and #2284 must not
  reopen its decisions.
- Machine translation of anything.
- Localising log lines, audit-log details or operator-facing diagnostics — those stay English.

## Today's code (worktree off `develop` 97bf6399)

### Front i18n setup

- Two supported languages and the fallback `'en'` live in
  `packages/shared-ts/src/lib/i18n/shared.ts:3-5`; `LOCALE_LABELS` (`:11-14`) already renders
  each language in its own tongue, so a switcher never needs translated option labels.
- The catalogue is 15 namespaces × 2 languages (`packages/shared-ts/src/lib/i18n/json/`, 3 150
  EN keys), one dynamic import per language and namespace
  (`packages/shared-ts/src/lib/i18n/backend.ts:34-71`). `common` and `response-message` are
  global; the rest are loaded per route from `staticData.i18nNamespaces`
  (`packages/shared-ts/src/lib/i18n/namespaces.ts:3-5`, `:20-38`).
- SSR: the root loader collects the namespaces of the matched route and asks a server function
  for `{ locale, resources }` (`apps/front/src/routes/__root.tsx:208-213` →
  `apps/front/src/server/i18n-locale.ts:48-56`). That server function resolves the locale from
  the cookie **only** (`:19-24`, re-exported in `apps/front/src/lib/i18n/server.ts:19-24`) and
  falls back to `'en'`.
- Client: the root loader prefers the cookie, then `document.documentElement.lang`
  (`apps/front/src/routes/__root.tsx:215-222`); `<html lang>` and `dir` come from that locale
  (`:763-765`). Zod's own messages are installed per language in `z.config(z.locales[locale]())`
  (`apps/front/src/lib/i18n/client.ts:31`), so **client-side form validation is already
  bilingual**; only server-authored text is not.
- `I18next` runs with `fallbackLng: false` (`apps/front/src/lib/i18n/react-i18n.ts:31-40`): a
  missing key renders the raw key, never an English sentence. That is why key parity matters
  (`packages/shared-ts/src/lib/i18n/response-message-parity.test.ts:10-33`) and why the
  `response-message` namespace is always loaded.

### The switcher: works where it exists, absent where the bug is seen

- `useSwitchLocale` (`apps/front/src/lib/hooks/use-switch-locale.ts:10-43`) wraps `switchLocale`
  (`apps/front/src/lib/i18n/locale-switch.ts:34-42`): write the cookie through a server function,
  broadcast to other tabs, then `router.invalidate()` so the root loader re-resolves and React
  rebuilds with the new language. It is single-flight (`:19-23`), tracks `isSwitching`
  (`:24`) and logs failures (`:29-33`).
- Cross-tab sync is real: `LOCALE_SYNC_CHANNEL` + `parseLocaleSyncMessage`
  (`locale-switch.ts:45-52`, receiver `apps/front/src/lib/tab-sync/tab-sync-listener.tsx:110`).
- It has **two** call sites, both behind a login or on the tenant picker:
  - the authed app shell user menu, as a `Language` sub-menu
    (`apps/front/src/components/app-shell/user-menu.tsx:113-146`), shared by the staff space and
    the tenant space;
  - the post-login tenant picker, a standalone icon button
    (`apps/front/src/layouts/simple-layout.tsx:37-81`, rendered at `:100`).
- It is **absent** from `AuthLayout` (`apps/front/src/layouts/auth-layout.tsx:32-89`), the
  single layout the root mounts for every auth surface (`apps/front/src/routes/__root.tsx:703-710`),
  and from `MarketingLayout`. The auth paths are `/login`, `/signup`, `/verify-email`,
  `/reset-password`, `/accept-invitation` (`apps/front/src/lib/auth/auth-paths.ts:7-13`).
  Consequence: a visitor cannot switch language before signing in, so a first visit on a French
  browser lands on an English login page — the reported bug.
- Existing proof the mechanism works: `apps/front/e2e/locale-switch.spec.ts:11-79` (menu switch
  flips `<html lang>` and copy, survives reload, flips a second tab), tagged `@i18n @806`.

### The `publyapp-locale` cookie

- Name: `${APP_ID}-locale` = `publyapp-locale` (`packages/shared-ts/src/lib/constants.ts:11`,
  `APP_ID` at `:4`) — written in the `login.ts` e2e helper too
  (`apps/front/e2e/helpers/login.ts:60-68`).
- Written only by `setLocale` (`apps/front/src/server/i18n-locale.ts:68-76`) with `path: '/'` and
  `maxAge: 30d`; read by SSR (`:20`), by the root loader client branch
  (`apps/front/src/routes/__root.tsx:215`) and by e2e helpers.
- The cookie is **not** tied to a session: logout clears the session cookie only
  (`apps/front/src/lib/server/session-actions.ts:251-278`), so a browser that already chose a
  language keeps it on the login page. The reported symptom is the first visit / a new browser,
  where no cookie exists and the fallback is `'en'`.
- `LOCALE_HEADER_KEY = 'X-PublyApp-Locale'` exists (`constants.ts:47`) but **nothing sends or
  reads it** — there is no API-side locale resolution anywhere (`grep` for `Accept-Language`,
  `RequestLocalization`, `IStringLocalizer`: zero hits in `apps/api`).

### Auth pages

- `/login` (`apps/front/src/routes/login.tsx:400`) declares `i18nNamespaces: ['auth']` and is
  fully translated; nothing about the page is hardcoded. There is simply no control to change
  language before authentication, and the SSR locale never leaves the cookie/`'en'` pair.
- The login server action (`apps/front/src/lib/server/session-actions.ts:74-113`) sets the
  session cookie and nothing else; the login response carries no language
  (`apps/api/Modules/Auth/Handlers/PasswordLogin.cs:57-62`, and `GetUserAuthDataResult` has no
  language either, `apps/api/Modules/Auth/Handlers/GetUserAuthData.cs:13-30`, `:74-80`).
- Server-side validation text is English and is displayed raw on this page: a 422's
  `fieldErrors.email[0]` is put straight into the form field
  (`apps/front/src/routes/login.tsx:174-189`). Those strings come from
  `apps/api/Lib/Validation/JsonElementRules.cs:83` ("Email is required"), `:97`, `:113`.
- `accept-invitation` is public and renders its brand copy from i18n
  (`apps/front/src/routes/accept-invitation.tsx:401`) but has no language control and no
  language hint from the invitation link (`AuthUtils.CreateAcceptInvitationUrl`,
  `apps/api/Modules/Auth/Utils/AuthUtils.cs:49-63`, carries only `token` and `id`).

### E-mails, now split by domain service (#2532)

- The split: `EmailService` is the single send path (`IEmailSender` port)
  (`apps/api/Infrastructure/Messaging/Email/EmailService.cs:3-35`), and three domain services
  render: `AuthEmailService` (verification, password reset, "verified"/"reset done"
  notifications, `AuthEmailService.cs:6-70`), `StaffEmailService` (staff invitation, joined
  notification, `StaffEmailService.cs:3-43`) and `TenantEmailService` (tenant invitation,
  `TenantEmailService.cs:3-36`). All four are singletons
  (`apps/api/Lib/ServiceRegistration.cs:230-233`).
- Every template is hardcoded English HTML in `EmailTemplates.cs` (137 lines): `TenantInvitation`
  `:23`, `StaffInvitation` `:45`, `PasswordReset` `:63`, `EmailVerificationWelcome` `:81`,
  `EmailVerificationRequest` `:99`, `StaffJoinedNotification` `:122`. Two more are built inline,
  outside `EmailTemplates`, in `AuthEmailService.cs:41-54` and `:57-70` — with a duplicated
  `_CreateHtmlLink` (`:19-22`). No locale parameter exists on any of them.
- Two producers must both carry a language:
  - the job path — `InvitationService.CreateTenantInvitationAsync` enqueues a job in the same
    transaction as the invitation (`apps/api/Modules/Invitations/Services/InvitationService.cs:323-333`),
    and the handler renders at execution time
    (`apps/api/Modules/Invitations/Jobs/TenantInvitationEmailJobHandler.cs:73-76`,
    `StaffInvitationEmailJobHandler.cs:66-69`) before the envelope is frozen into
    `email_prepared_sends` and resent byte-identically (`apps/api/Modules/Messaging/Jobs/EmailJobHandlerBase.cs:272-303`);
  - the legacy outbox — `TenantAsStaffService` writes an `InvitationEmailOutbox` row when a tenant
    is created with initial users (`apps/api/Modules/Tenants/Services/TenantAsStaffService.cs:864-869`),
    and `InvitationEmailOutboxDispatcher` sends it later
    (`InvitationEmailOutboxDispatcher.cs:191-212`). The row has `email`, `kind`, `tenant_name`,
    `token` and no language (`apps/api/Modules/Invitations/Entities/InvitationEmailOutbox.cs:38-110`).
- The inviter is already stored: `Invitation.InvitedByUserId`
  (`apps/api/Modules/Invitations/Entities/Invitation.cs:54`), set by every factory (`:105`, `:135`,
  `:166`). So the inviter's language can be resolved at send time without a new column.
- Tenant-level locale already exists and is already editable, but is purely decorative:
  `tenants.default_locale` (`apps/api/Modules/Tenants/Entities/Tenant.cs:50`), validated as
  `'en' | 'fr' | null` (`apps/api/Modules/Tenants/Validation/TenantValidationRules.cs:120-167`),
  exposed in tenant settings (`apps/api/Modules/Settings/Handlers/Tenant/GetTenantSettingsForTenant.cs:78`)
  and rendered as a "Default locale" select
  (`apps/front/src/routes/authed/tenant/settings/_settings-general-regional-card.tsx:41-46`).
  Nothing reads it to render anything.

### API validation and error messages

- The API has no localization pipeline: no `RequestLocalization`, no `Accept-Language`, no
  resource file. `SupportedLanguage` is a three-field constants class
  (`apps/api/Lib/SupportedLangage.cs:1-6`, note the typo in the class name) used only by
  permission seed translations (`apps/api/Modules/Tenants/Permissions/TenantPermissionsForStaff.cs:20-21`)
  — an existing precedent that per-language text lives in data, not in code.
- The intended contract is explicit: a problem carries a `translationKey` for the front plus a
  human `detail` for diagnostics (`apps/api/Lib/ProblemResults/AppProblemDetails.cs:13-46`), and
  `ApiResponse` documents `Message` as "usually in English for debugging" next to its `Key`
  (`apps/api/Lib/ApiResponse.cs:8-12`). `ResponseKeys.g.cs` (937 lines) is generated from
  `response-message.en.json` at build (`apps/api/PublyApp.Api.csproj:100-104`,
  `packages/scripts-cs/Commands/GenerateTranslationKeys.cs:39-55`).
- So the user-facing text is supposed to come from the front's `response-message` namespace (185
  keys, EN/FR parity-tested). It often does not: `getFailureMessage` prefers the API's English
  `detail` whenever the translator returns nothing
  (`packages/shared-ts/src/lib/api-failure/to-api-failure.ts:344-352`), and the translator
  deliberately returns nothing for most keys (`apps/front/src/lib/i18n/use-response-message-translator.ts:17-33`,
  allow-list of 14, plus a few special cases). In a French UI a large share of API errors
  therefore still render an English sentence.
- Field-level validation has no keys at all: `ValidationProblemDetails.Errors` is
  `IDictionary<string, string[]>` of prose (`apps/api/Lib/ProblemResults/ValidationProblemDetails.cs:13-18`),
  filled from FluentValidation's `result.ToDictionary()`
  (`apps/api/Lib/Filters/ReqBodyValidationFilter.cs:42-47`) and from binding failures in
  `CustomExceptionHandler` (`apps/api/Lib/Extensions/CustomExceptionHandler.cs:79-112`, which
  already knows how to attach structured `extensions`, e.g. `maxBytes` at `:71-78`).
- Volume to localise, measured in this worktree (non-test files):
  - 236 `.WithMessage(...)` calls in 33 files, 79 of them in the single shared
    `apps/api/Lib/Validation/JsonElementRules.cs` (1 210 lines);
  - 538 `TypedProblems.*` call sites, 261 of them `BadRequest`;
  - 21 `ApiResponse.Create` messages;
  - 8 e-mail templates (6 + 2 inline).
- The front's own form validation never reaches those messages on the happy path: RHF + Zod
  reject first, with bilingual messages. The API's English prose surfaces mostly on the auth
  pages (no Zod equivalent for "this e-mail exists") and on server-enforced business rules.

### `docs/guides/languages.md` and the guides that actually cover i18n

- `docs/guides/languages.md` is **not** about natural languages: it is the owner rule that every
  program is C# or TypeScript (`.js`/`.mjs`/`.sh`/`.py` forbidden, shell allowed as one-line glue).
  Nothing in #2284 may cite it as i18n policy, and this work adds no program in another language.
- The real, still-thin documentation of product i18n is
  `docs/guides/architecture-details.md:106-136` (four bullet points: where the JSON lives, the
  generated C# keys, the three "namespaces" — note it still names `zod`, which is zod's own locale
  pack today, not a namespace) and `DESIGN.md:48-57` (copy rules, namespace mirroring). There is
  no guide on *language selection*, which is exactly what this spec defines; once D1–D8 are
  decided, the standing rule belongs in `DESIGN.md` + `docs/guides/architecture-details.md`, not
  in this record.

### Hardcoded strings audit — what is guarded, what is not

| Surface | Guard today | Gap |
|---|---|---|
| `apps/front/src` UI literals | `no hardcoded English UI literal escapes t()` scans the whole tree (`apps/front/src/lib/i18n/key-coverage.test.ts:1757-1773`), with canaries for JSX text, attributes, template literals and concatenation (`:1187-1560`) | none known; tests are excluded by design |
| Key resolution | every `t('…')`/`i18nKey` literal must resolve in both bundles (`key-coverage.test.ts:1171+`); `response-message` EN/FR parity (`response-message-parity.test.ts:10-33`) | other namespaces have no per-namespace parity test — the coverage test catches missing FR keys only for keys actually used |
| `<Trans>` | every production call site has a spec in `trans-render.guard.test.tsx` | none |
| `packages/shared-ts` source | not scanned by the front guard (it starts at `apps/front/src`) | shared-ts has no user-visible literals today; worth stating |
| `apps/api` (validation, problems, e-mails) | **nothing** | 236 + 538 + 8 strings, all English |

Conclusion for the audit item: the front is already guarded and no new bespoke guard is justified
(the repo's bespoke-guard admission rule forbids one without proof of need); the audit is the API
inventory above, closed slice by slice, with the remainder tracked in the follow-up list of
slice 7.

## Scope to define — answers

### 1. The switcher works and is findable on auth, tenant and staff spaces

Verified working (user menu, tenant picker, cross-tab, e2e). Not findable where the bug is
reported: no control on `AuthLayout` or the marketing header.

- **RECOMMENDED:** extract the existing button from `simple-layout.tsx:37-81` into one
  `LanguageSwitchButton` component and mount it in `AuthLayout` (top-right of the form column),
  in `MarketingLayout` next to the theme toggle, in `SimpleLayout` (unchanged behaviour) and keep
  the user-menu sub-menu — one component, four mounts, no new state.
- **Alternative:** add the control to auth pages only; leaves the marketing site English-only and
  keeps two copies of the button.

### 2. First-visit default: browser language or a fixed default

- **RECOMMENDED:** browser language — `Accept-Language` on SSR, `navigator.languages` on the
  client, restricted to `SUPPORTED_LANGUAGES`, falling back to `'en'`; no cookie is written until
  the visitor picks a language, so the app keeps following the browser until then.
- **Alternative:** keep `'en'` as the fixed first-visit default; simplest, and the complaint
  (French visitor sees English) stays until they find the new switcher.

### 3. A language stored per user, restored at login

- **RECOMMENDED:** add a nullable `users.language` (see Data model), return it from the login
  response, and have the login server action write the existing `publyapp-locale` cookie in the
  same response — one extra field, one extra `setCookie`, no extra round trip; the cookie stays
  the fast path, the column is the source of truth.
- **Alternative:** keep the cookie only and never touch the schema; a user loses the choice on
  every new device and every cookie clear, which is the current complaint.

### 4. E-mails in the recipient's language; for an invitation, the inviter or the default

- **RECOMMENDED:** recipient's `users.language` → the tenant's `default_locale` when the mail is
  tenant-scoped → `'en'`; for an invitation the "recipient" is unknown, so resolve the
  **inviter's** `users.language` (`Invitation.InvitedByUserId`) → tenant `default_locale` → `'en'`,
  at send time, with no new column on the outbox.
- **Alternative:** for an invitation, always use the tenant `default_locale` (ignores the
  inviter's own language); one less lookup, and a French inviter in an English-default tenant
  sends an English invitation, which is the symptom reported.

### 5. API error and validation messages in the same language

- **RECOMMENDED:** keep the existing split of responsibility — the API returns keys/codes, the
  front renders text. Close the two leaks: (a) in a non-English UI the front always resolves the
  `translationKey` instead of falling back to the English `detail`, with structured `extensions`
  carrying the specifics (the mechanism already exists, `use-response-message-translator.ts:50-70`);
  (b) 422 field errors gain an additive, closed-set `errorCodes` map (`code` + `args`) that the
  front translates, converted per slice, while `errors` prose stays as the English/debug fallback.
- **Alternative:** localise server-side — the API reads the locale from a header
  (`LOCALE_HEADER_KEY`, already defined and unused) and renders `detail`/`errors` itself from a
  second catalogue; rejected for v1 because it duplicates the 185 response-message keys into C#
  and does not touch the 538 bespoke `detail` strings anyway.

### 6. Audit of hardcoded strings left outside i18n

- **RECOMMENDED:** treat the inventory above as the audit: front is guarded (no work), API is the
  gap (236 validator messages, 538 problem sites, 8 e-mail templates, 21 response messages);
  close it slice by slice, highest-traffic first (auth pages, invitations), and track the
  remainder as a checklist in slice 7 — no new bespoke guard (the admission rule forbids one).
- **Alternative:** add an xunit architecture test forbidding a string literal in
  `TypedProblems.*`/`WithMessage`; it would fail on 774 existing sites, needs a large allow-list,
  and does not prove anything a reviewer cannot see in the diff.

## Data model

All migrations are expand-only; the contract (cleanup) step is not part of this work.

1. **`users.language`** (new column, `AddUserLanguage`): `text null`, with a **new** check
   constraint `CK_User_Language` (`language IS NULL OR language IN ('en','fr')`). Nullable on
   purpose: `null` means "never chose", so the user follows the tenant default then the browser;
   a non-null default would freeze every existing user to English and destroy that information.
   No backfill. No index (never filtered on).
   Entity/config to touch: `apps/api/Modules/Users/Entities/User.cs:13-64`,
   `UserConfiguration.cs:8-17`.
2. **`tenants.default_locale`** — **no change**. It already exists, is validated and is edited in
   tenant settings; this work gives it its first reader (e-mail and invitation fallback). It
   remains nullable = "no tenant default".
3. **`invitation_email_outbox`** — **no change**. The inviter's language is reachable through
   `Invitation.InvitedByUserId` at send time; freezing a `language` column would be a second
   source of truth for a value that is read seconds after it is written.
4. **No new table** for supported languages: the closed set stays in code
   (`packages/shared-ts/src/lib/i18n/shared.ts:3`, `apps/api/Lib/SupportedLangage.cs:1-6`). A
   table would be a third source of truth with no reader.
5. **Wire additions** (additive, no breaking change): `language` on `GetUserAuthDataResult` and
   `PasswordLoginResult`; `language` as an optional `PatchField<string?>` on
   `UpdateAccountProfileBody`; `errorCodes` alongside `errors` on 422 problem bodies.

## Language resolution: one order, one place

Two resolvers, one per side — a pure function on the front, a small service on the API — so no
call site invents its own order.

**UI (front), highest priority first:**

1. explicit choice — the `publyapp-locale` cookie;
2. the signed-in user's stored `users.language` (applied at login, see slice 2);
3. the browser — `Accept-Language` on SSR, `navigator.languages` on the client;
4. `'en'`.

Only step 1 ever comes from a control; steps 2–3 are defaults, and step 2 wins over step 3 so a
French user on an English laptop gets French on the next login.

**E-mail (API), highest priority first:**

| Mail | 1 | 2 | 3 |
|---|---|---|---|
| to an existing user (verification, reset, staff joined, verified/reset notifications) | `users.language` | `tenant.default_locale` when tenant-scoped | `'en'` |
| invitation (tenant or staff) | inviter's `users.language` | `tenant.default_locale` for a tenant invitation | `'en'` |
| unknown recipient (password reset on an unregistered address) | — | — | `'en'` (the response must not reveal registration) |

The resolution is a small service in the API (`ILanguageResolver`) that reads `DbContext`; the
e-mail services stay singletons and receive an explicit `SupportedLanguage` argument. E-mail
rendering must never query the database (ports-and-adapters: one side effect, one port, and the
renderer is pure).

## Delivery: small ordered slices (each ≤ 600 non-test lines)

Every slice ships alone, is demo-able, and leaves the product consistent. Tests listed are the
ones the slice adds or extends.

### Slice 1 — One switcher everywhere, browser first-visit, no schema change

Extract `LanguageSwitchButton` into `apps/front/src/components/i18n/language-switch.tsx`; mount it
in `AuthLayout` and `MarketingLayout` (and keep `SimpleLayout` + user menu on the same component).
Add `negotiateLanguage(acceptLanguage)` next to `SUPPORTED_LANGUAGES` in shared-ts (no new
dependency; parse the q-values of `fr-CA,fr;q=0.9,en;q=0.8`). Server: `loadI18nForRequest` tries
cookie → `getRequestHeader('accept-language')` → `'en'` (`server/i18n-locale.ts:48-56`); client:
cookie → `document.documentElement.lang` → `navigator.languages` → `'en'`
(`routes/__root.tsx:215-222`). No cookie is written on this path.

Tests: `negotiate.test.ts` (region tag, q-values, `*`, malformed header, unknown language);
`language-switch.test.tsx` (renders both labels, calls `switchLocale`, disables while switching);
layout tests updated (`simple-layout.test.tsx:23-40`); e2e additions to
`apps/front/e2e/locale-switch.spec.ts`: login page has the control and flips to FR, and a fresh
context with `Accept-Language: fr-FR` renders `/login` in French with no cookie. ~180 non-test lines.

### Slice 2 — `users.language`: column, read, write, restore at login

Migration `AddUserLanguage` (+ `CK_User_Language`); `User.Language`; `language` on
`GetUserAuthDataResult` and `PasswordLoginResult`; new optional `Language` `PatchField` on
`UpdateAccountProfileForTenantBody` + validator (extract the allowed-values predicate from
`TenantValidationRules.cs:120-167` into a shared `LocaleValidationRules` and give it user-specific
messages; the tenant messages stay as they are) + handler +
`AccountProfileResult`; a language select in the tenant profile page
(`apps/front/src/routes/authed/tenant/account/profile.tsx`); login server action writes the
locale cookie when the response carries one (`session-actions.ts:74-113`).

Tests: migration expand/contract gate (`just ci-migration-expand-contract`); handler spec for
set / clear / invalid value; `PasswordLogin` spec asserting the field; front vitest for the
profile form and the schema; e2e: choose FR in the profile, log out, log in, `<html lang="fr">`
with no cookie beforehand. Impersonation sessions are explicitly out of this slice (they start
without a password); noted as a follow-up. ~260 non-test lines.

### Slice 3 — E-mail language: catalogue, plumbing, all eight templates

`apps/api/Localization/email.en.json` + `email.fr.json` (new, email-only copy; not a front
namespace, so the front bundle never grows) with a small `EmailMessageCatalog` singleton loading
both embedded resources, plus a parity spec (same keys, same placeholders, non-empty values).
`EmailTemplates` gains a `SupportedLanguage` parameter for all six templates; the two inline
templates in `AuthEmailService.cs:41-70` move into `EmailTemplates` (killing the duplicated
`_CreateHtmlLink`). `IStaffEmailService` / `ITenantEmailService` / `IAuthEmailService` methods gain
an explicit `language`; `ILanguageResolver` resolves it. Job handlers resolve and pass
(tenant invitation: `Include(i => i.Tenant)` then `tenant.DefaultLocale` as fallback; staff
invitation: `'en'` fallback). The outbox dispatcher resolves from `Invitation.InvitedByUserId`
and, for a tenant invitation, the tenant reached through `Invitation.TenantId` (the batch already
includes `Invitation`, `InvitationEmailOutboxDispatcher.cs:71-75`; it needs
`.ThenInclude(i => i.Tenant)`).

Tests: catalogue parity + placeholder-set equality; renderer spec per template × language
(subject and body contain the localized sentence, the link is unchanged); `ILanguageResolver`
spec (user wins, tenant fallback, null → `'en'`, unknown user → `'en'`); job-handler spec for a
French inviter in an English-default tenant; outbox dispatcher spec for the same; a spec proving
the frozen `email_prepared_sends` row is re-sent byte-identically after a language change (the
language is resolved once, at render). ~420 non-test lines — split into 3a (auth + staff
notifications) and 3b (invitations) if the diff exceeds the cap.

### Slice 4 — The invitation link carries the language

`AuthUtils.CreateAcceptInvitationUrl(token, email, language)` appends `lang`; the two callers
(`EmailTemplates.cs:29`, `:47`) pass the resolved language; `/accept-invitation` accepts an
optional `lang` search param and, on SSR, uses it for that render and writes the locale cookie
(so accepting the invitation lands the new user in the language the e-mail was written in).
`GetStaffInvitationLink` (`apps/api/Modules/Invitations/Handlers/Staff/GetStaffInvitationLink.cs:46`)
passes the same resolved language.

Tests: URL builder spec (param present, existing `token`/`id` untouched); accept-page test for
`?lang=fr` (French copy, `html lang`, cookie set) and for an invalid `lang` (ignored, no crash);
e2e: open a generated French invitation link in an English browser and read the page in French.
~90 non-test lines.

### Slice 5 — API problem details: the key is the message

`getFailureMessage` / `useResponseMessageTranslator`: in a non-English UI, resolve the
`translationKey` first and never fall back to the API's English `detail`; extend the structured
cases (`extensions`) for the keys that must name a limit, a destination or a segment. In English,
keep today's behaviour (the `detail` is often more specific). No API change.

Tests: `to-api-failure` unit tests per failure kind (key resolved wins over `detail`, unresolved
key → localized generic, English unchanged); translator tests for each new structured case;
`login.test.tsx` / one mutation-flow test proving a French 400 shows a French sentence. ~200
non-test lines.

### Slice 6 — API validation: additive `errorCodes`

`ValidationProblemDetails` gains `ErrorCodes: IDictionary<string, ErrorCode[]>` where
`ErrorCode = { code, args }`, a closed set derived from the 79 shared rule messages (~20 codes:
`required`, `not-a-string`, `too-long`, `invalid-email`, `invalid-password`, `not-a-guid`,
`out-of-range`, `invalid-enum`, `unknown-field`, …). `JsonElementRules`, the two request filters
(`ReqBodyValidationFilter`, `ReqQueryValidationFilter`) and `CustomExceptionHandler`'s binding
branches fill it next to the existing `errors` (which stays, unchanged, as the English/debug
fallback). Front: translate codes in the `response-message` namespace, prefer them over `errors`
prose, and stop copying raw API sentences into form fields — the login form
(`apps/front/src/routes/login.tsx:174-189`) and every other consumer of `failure.fieldErrors`
(`apps/front/src/lib/roles/role-edit-details-save-failure.ts:47-63`,
`apps/front/src/routes/authed/staff/invitations/new.tsx:272`, …).

Tests: one spec per shared rule asserting code + args; filter specs asserting the map is present
and mirrors `errors` keys; front unit tests per code; login 422 in French (field message in
French); a spec that an unknown/absent code falls back to a localized generic field message, never
English. ~320 non-test lines.

### Slice 7 — Audit closure (no code in the first PR)

Convert the remaining bespoke handler messages and problem `detail`s to codes/keys, highest
traffic first, one PR per domain; each PR shrinks the inventory. The inventory table above is the
working checklist; the follow-up list lives in the issue, not in a new guard.

## What .NET 11 brings (#2325) — noted, not depended on

#2325 lists, among the post-migration follow-ups, "Minimal APIs: async validation, binding-failure
filters, localized validation messages (helps #2284)". Treat it as an accelerator, never a
dependency:

- It localizes **framework-generated** validation (binding and DataAnnotations), i.e. exactly the
  `Body`/`TimeZone` 422s `CustomExceptionHandler` builds by hand today
  (`CustomExceptionHandler.cs:79-112`). Adopting it later would delete that hand-built branch.
- It does **not** translate FluentValidation `.WithMessage` (236 sites) nor `TypedProblems`
  `detail` (538 sites), which are our own strings; the front-owns-text design above therefore
  stays valid after the migration.
- The migration itself is gated by Npgsql/EF/Aspire/`aspnet:11.0` releases and by the OpenAPI 3.x
  work (#2325, blockers). No slice here waits for it: if #2325 lands first, slice 6 simply keeps
  its `errorCodes` for our rules and drops the binding-failure special case.

## Owner decisions needed

Each line is a yes/no ratification; the recommendation is the first clause.

- **D1 — first-visit default:** browser language, no cookie until an explicit choice. (Alt: fixed `en`.)
- **D2 — persistence:** `users.language`, nullable, restored at login through the existing cookie. (Alt: cookie only.)
- **D3 — switcher placement:** the same component on auth, marketing, tenant picker, staff/tenant user menu. (Alt: auth pages only.)
- **D4 — invitation e-mail language:** inviter's stored language → tenant `default_locale` → `en`. (Alt: tenant default only.)
- **D5 — invitation landing page:** carry `?lang` in the invitation link and honour it. (Alt: landing page follows the browser only.)
- **D6 — API text:** keys/codes are the user-facing channel; the API never needs a locale header. (Alt: server-side localisation from a header; later, if ever.)
- **D7 — validation messages:** additive `errorCodes` + `args` on 422 bodies, `errors` prose kept as debug. (Alt: one translation key per sentence, 236 catalogue entries.)
- **D8 — no backfill:** existing users keep `language = null` and follow the tenant default / browser until they choose. (Alt: backfill from the cookie at next login, storing an inferred choice.)

## Risks and open points

- **Two e-mail producers.** The job path and the legacy outbox both need the language; slice 3
  must touch both or the tenant-creation invitation stays English. Verified in this worktree,
  not assumed.
- **Frozen envelopes.** `email_prepared_sends` is re-sent byte-identically
  (`EmailJobHandlerBase.cs:272-303`), so a language change after enqueue never rewrites an
  already-prepared mail — intended, and asserted in slice 3.
- **`fallbackLng: false`.** Any new key must land in both bundles in the same PR, or the raw key
  is shown; only `response-message` has a parity test today.
- **The cookie is per browser.** D2 restores the choice at login only; two devices with different
  cookies converge at the next login, never mid-session. Accepted.
- **`docs/guides/languages.md` is a false friend** (programming languages). The standing i18n rule
  this spec produces belongs in `DESIGN.md` and `docs/guides/architecture-details.md`.
- **Slice 5 trades detail for language.** A key whose translation is less specific than the
  English `detail` loses that specificity once the front stops falling back; the slice must add
  structured `extensions` for the keys already on the allow-list before the fallback is removed,
  and the English path stays exactly as it is today.
- **The tenant default is tenant-admin data.** Changing `default_locale` silently changes the
  language of e-mails to members who never chose one. That is the point of a fallback, but the
  settings screen may deserve a one-line hint (UI copy, not a new mechanism).
- **Estimate risk on slice 6.** The ~20-code collapse is a design bet on the shared rules; if
  bespoke messages turn out to need most of the codes, the slice splits per domain instead.
