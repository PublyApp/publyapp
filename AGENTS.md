# AGENTS.md

This file provides guidance to AI coding assistants when working with code in this repository.

## AI Orchestration

For multi-task orchestration, follow `~/ai-orchestration-playbook/PLAYBOOK.md`
and this repo's adapter at [`.ai/orchestration-adapter.md`](.ai/orchestration-adapter.md).

## Code quality — palier 1 (HARD, owner decision 2026-11-18)

The rules (zones, function cap, no zone may rise, PR size) are the shared [Code quality — palier 1](https://github.com/radandevist/conventions/blob/main/rules/quality.md)
rule; never restate them here. This repo's numbers live in the CODEOWNED [`quality.config.json`](quality.config.json)
and never rise (only the owner may allow a raise). The gate is the shared command `pnpm check:quality`
(`conventions quality`), wired in the [`justfile`](justfile) and [`ci.yml`](.github/workflows/ci.yml); the local
procedure, owner labels, known limits and the palier history are in
[the quality-ratchet guide](docs/guides/quality-ratchet.md). The measurement ships **Linux x64 binaries only**:
Linux CI is authoritative, and a macOS/Windows workstation runs it under WSL/Linux or leaves it to CI.

**Admission.** The bespoke script this section used to admit as an exception to the « Bespoke guard admission »
hard rule is retired by [#2614](https://github.com/PublyApp/publyapp/issues/2614): an off-the-shelf tool now
enforces the same three rules with the same numbers, which was the recorded retirement condition. The gate is a
command from the exact-pinned `@radandevist/conventions` package, so it is not a repository-specific guard.

**Review severity.** A breach of the shared rules is a **blocking QUALITY finding**, outside the usual
CRITICAL/MAJOR/MEDIUM/MINOR user-scenario rubric: it blocks the merge and is never downgraded to MINOR.

Palier 1 targets (end of December 2026) and the 2026-11-18 measurements: issue
[#2438](https://github.com/PublyApp/publyapp/issues/2438). Work items:
[#2439](https://github.com/PublyApp/publyapp/issues/2439) (front),
[#2440](https://github.com/PublyApp/publyapp/issues/2440) (tooling),
[#2441](https://github.com/PublyApp/publyapp/issues/2441) (tests).

## Project Overview

PublyApp is a modern full-stack multi-tenant SaaS application built with .NET 11.0 and React 19. The monorepo architecture uses Turborepo and pnpm workspaces with three user scopes: Staff (platform administrators), Tenant (organization-level users), and Project (project-level users).

## Development Commands

### Starting Development Servers

```bash
# The whole local stack (Aspire AppHost: Postgres 5454, migrations, API 5000, worker,
# front 5050) for the current folder, or for a PR / issue / branch from anywhere in the repo.
# A missing worktree is created under .worktrees/ (issue without a branch → feat|fix/<n>-<slug>).
just dev
just dev 2297
just dev feat/2172-renditions-api

# Single pieces, when you only need one:
#   just dev-api             # API with hot reload (5000) — needs the AppHost database running
#   just dev-front           # frontend only (5050)
```

One app at a time: `just dev` stops the stack already running before starting the new one.
Branches created before #2305 are refused — update them with develop first.

Drive `apps/front` — the app that actually ships — with `just dev-front`, `just dev <pr-or-issue-number>`, `pnpm --filter front <script>` or the `just ci-front` gate. See also the retired-app note below.

`just dev` applies pending migrations before the API and the worker start; `just db-migrate`
targets the AppHost database and needs `just dev` running.

**Windows note:** the repo `justfile` uses PowerShell 7 (`pwsh`) on Windows (not Windows PowerShell 5.1).

### Configuration (AppEnvironment)

The API reads configuration exclusively from environment variables via `AppEnvironment` (`apps/api/Lib/AppEnvironment.cs`).

- Repo-root `.env.example` is the committed template; copy it to `.env.development` for local
  development. The API loads only `.env.development`, when the host environment is `Development`
  (and, for config values only, when it is unset), then validates the resulting environment
  variables. A local `.env.production` may be **gitignored** as a manually imported personal
  reference, but the application does not consume it. Deployed variables come from the active PaaS
  configuration/secrets service (Dokploy today). Real env files must never be committed — keep the
  committed template in sync when you add a variable.
- A plain `dotnet build` keeps `apps/api/openapi.json` in sync: an incremental MSBuild target runs the just-built assembly's `openapi:generate` verb after Build (`Configuration=Test` excluded; opt out with `-property:PublyAppGenerateOpenApi=false`). That verb maps the endpoint graph without booting the host — no server, hosted service, database, key ring or runtime configuration, and no `APP_ROLE`. `pnpm openapi:generate` builds then runs the same verb explicitly (one write, no `dotnet run` host build). Generation is hard-gated by `PUBLYAPP_OPENAPI_GENERATE=1`, set for the build Exec and by the script, so the argument alone can never select generation in a deployed process. The `just db-*` recipes still export `APP_ROLE=api` because `dotnet ef` builds a host to resolve `AppDbContext`.
- Keep secrets out of the repo: `.env.example` carries placeholders for genuine secrets and safe defaults for local Compose; real values live in your local `.env.development`, in the deployment platform's env management, or in CI secrets.

### Building

```bash
just build-api                     # Build .NET API
pnpm --filter front build          # Build the shipped frontend for production
just deploy-images                 # Build + push the three GHCR release images
```

Releases use
`just deploy-images` to build and push the `api`, `migrate`, and `front` images from a clean
checkout.

**Releases.** One version for the whole product (`packages/publyapp/package.json`, its `CHANGELOG.md`); a shipped-code PR with a `feat`/`fix`/`perf` or `!` title adds a note with `pnpm changeset` (or the `no-changeset` label).
The `release` workflow opens the version PR; the production deploy creates the `vX.Y.Z` tag — [`docs/guides/releases.md`](docs/guides/releases.md).

### Code Quality

```bash
just lint && just format             # oxlint + oxfmt, both fixing by default
pnpm --filter front typecheck          # TypeScript type checking (front)
just knip                              # Check for unused dependencies
```

Dependency health (Dependabot + `pnpm audit`): [`docs/guides/dependency-health.md`](docs/guides/dependency-health.md).
Observability (custom meters, exported job metrics): [`docs/guides/observability.md`](docs/guides/observability.md).

### Git hooks — active in every worktree, no manual step (issue #1852)

The hooks are **versioned** in `.husky/`: `pre-commit` runs lint-staged
(auto-formats staged files), `pre-push` blocks direct pushes to protected
branches. They are wired automatically — the root `prepare` script runs
`packages/scripts-ts/src/install-git-hooks.ts`, which points `core.hooksPath`
at the versioned `.husky` dir in the clone's **shared** git config. Every
existing and newly created worktree of the clone inherits that setting
immediately, so commits are formatted in every worktree with zero per-worktree
setup. The previous husky-generated `.husky/_` scheme silently left fresh
worktrees with no hooks at all (three PRs went red on it); do not reintroduce a
generated hooks directory. The hook files stay shell scripts on purpose (owner, 07/11): git runs them from IDEs and GUIs
where Node may not be on `PATH`, so `pre-commit` looks for pnpm itself. The installer fails loudly when it cannot wire the
hooks. `commit-msg` also refuses a commit whose author, committer or `Co-authored-by` e-mail is not on `packages/scripts-ts/src/commit-identity-allow-list.json` (#2811; the same check runs in CI on the PR's own commits). CI wires hooks explicitly via the `Install Git hooks` step
(`pnpm run prepare`) in every verification job of `ci.yml`.

### Database Operations

```bash
just db-migrate                # Run EF Core migrations
just db-add MigrationName      # Add new migration
just db-reset                  # Drop and recreate database
just db-remove                 # Remove last migration
```

### API Client Generation

After backend changes that modify the API contract:

```bash
pnpm openapi:generate  # Write apps/api/openapi.json from the endpoint graph
just generate-client    # Regenerate the spec, then the TypeScript client
```

The spec follows the API surface on every build (incremental after Build); `pnpm openapi:generate` forces it explicitly by building and running the just-built assembly. The frontend TypeScript client is generated from that committed document. Both must be regenerated together when the API contract changes.

### Running Tests

```bash
just test-api                  # Run API integration tests (requires Docker)
pnpm --filter front test       # Run the front unit/component suite (Vitest)
```

**Timeout protection for front guards:** front guard tests and check scripts route through `apps/front/scripts/run-guarded.ts` — every `test:*`/`check:*`/`verify:*` script, the check-script invocations inside `preinstall`, `typecheck` and `generate:route-tree`, and the front image runtime check step in `ci.yml`. The wrapper spawns each guard in its own process group and SIGKILLs the entire tree on timeout, replacing an indefinite gate-lock (issue #1525) with a failure that names the guard and its duration. The coverage gate `apps/front/scripts/guards/check-guard-coverage.ts` runs inside `pnpm --filter front test` and fails naming any `test:*`/`check:*`/`verify:*` script or bare `node` invocation that bypasses the wrapper. Exempt by design: the long-running `dev` and `start` servers (a 300s bound would kill them mid-session). Vitest `vitest run` calls (the main unit suite) are likewise not wrapped — they use Vitest's internal per-test timeouts. Default timeout is 300s (measured durations: `docs/records/2026-08-30-analysis-front-guard-durations.md`); override via `GUARD_TIMEOUT_SECONDS`.

**Prerequisites:** Docker must be running (Testcontainers spins up Postgres automatically).

### Pre-push gate

Agents run `just verify` before every push; the full suites are CI's job unless `verify` says `FULL`.

```bash
just ci                # Mirror of CI (no e2e) + the full API suite — run before pushing
just ci-migration-expand-contract # New migration safety gate for expand/contract DB rollout
just ci-full           # just ci + both e2e suites
```

**CI runs the API suite since #1462** (`.github/workflows/ci.yml` runs it in its API
lane, sharded eight ways by measured duration through `just test-api-shard` since #2615), so
`just ci` mirrors it locally (unsharded `just test-api`) rather than exceeding CI on the
backend. The central workflow is now the sole PR validation workflow; PR B removed the
eight predecessor workflows.
`just ci-drift` fails if a workflow gains or changes a step the local gate has not been
reconciled against — never bump a hash in `packages/scripts-ts/src/ci-gate-manifest.json` without reading
the step it points at. Full details, exemptions, and known gaps:
[`docs/guides/local-ci-gate.md`](docs/guides/local-ci-gate.md)

```bash
# Run a specific test class
cd apps/api && dotnet test Tests/PublyApp.Api.Tests.csproj -c Test --filter "FullyQualifiedName~PasswordLoginSpec"

# Run a specific test method
cd apps/api && dotnet test Tests/PublyApp.Api.Tests.csproj -c Test --filter "ItShouldReturnSessionTokenWithValidCredentials"

# Run a single front test file (`pnpm ... test` is a chain of guards, so call vitest directly)
pnpm --filter front exec vitest run src/components/ui/avatar.test.tsx
```

For the full guide on writing and debugging integration tests, see [`docs/guides/api-integration-tests.md`](docs/guides/api-integration-tests.md).

For when a change needs an end-to-end test (the five criteria) and the tag vocabulary, see [`docs/guides/e2e-coverage.md`](docs/guides/e2e-coverage.md) and [`docs/guides/e2e-tags.md`](docs/guides/e2e-tags.md).

## Architecture

### Ports and adapters (HARD, owner decision 2026-11-24, TypeScript and .NET)

Every side effect or I/O (logs, e-mail, analytics, external APIs, storage, browser storage) goes
**service → small port → adapter**. Full rule: [`docs/conventions/ports-and-adapters.md`](docs/conventions/ports-and-adapters.md),
a verbatim copy generated from the installed `@radandevist/conventions` package by `pnpm conventions:sync`.
Never edit the copy: change the shared rule in radandevist/conventions, release, bump the package, then run `pnpm conventions:sync`.
In short:

- Business code calls the **service** only (for example `logger`, `EmailService`). The service does the
  shared work once (level, redaction, consent, journal), then calls a port.
- A **port** is a small interface for one need (`ILogger.write`, `IEmailSender.SendAsync`, `ISocialPublisher`).
  One adapter per library or API; it may implement several ports.
- **Adapter name = library + function + `Adapter`**: `WinstonLoggerAdapter`, `ResendEmailAdapter`,
  `MastodonSocialAdapter`. TS files in kebab-case under `adapters/`; C# files PascalCase, named like the type.
- Only the wiring and tests import adapters. Tests use a `Memory…Adapter`, never a `console` spy.

PublyApp's map (existing ports, what still has to move): [`docs/guides/ports-and-adapters.md`](docs/guides/ports-and-adapters.md).

### SOLID and design patterns (HARD, owner decision 2026-11-25, TypeScript and .NET)

SOLID and the 23 Gang of Four patterns, written problem → pattern. Full rules:
[`docs/conventions/solid.md`](docs/conventions/solid.md) and
[`docs/conventions/design-patterns.md`](docs/conventions/design-patterns.md), verbatim copies generated
from the installed `@radandevist/conventions` package by `pnpm conventions:sync`.
Never edit a copy: change the shared rule in radandevist/conventions, release, bump the package, then run `pnpm conventions:sync`.
A pattern answers a problem: no problem, no pattern (YAGNI). Singleton is a DI lifetime (`AddSingleton`,
one module-level instance), never a class with a static `Instance`.
PublyApp's map (what already follows, verified candidates): [`docs/guides/design-patterns.md`](docs/guides/design-patterns.md).

### Monorepo Structure

```
apps/
├── api/              # .NET 11.0 Web API backend — also the worker (APP_ROLE=worker) and migrator
└── front/            # THE frontend: TanStack Start + Base UI + Tailwind v4 (deployed)

packages/
├── shared-ts/        # Shared TypeScript utilities, validations, i18n
│   └── src/              # source code (lib/, utils/, validations/, types/, @types/)
├── client-ts/        # Auto-generated TypeScript API client
├── lint-ts/          # Custom oxlint/ESLint rules (@org/lint-ts)
├── lint-cs/          # Custom Roslyn analyzers (PublyApp.Analyzers)
├── scripts-cs/       # Codegen tooling (PublyApp.Scripts)
└── _tsconfig/        # Shared TypeScript configurations
```

There is **no `apps/jobs`**. Background jobs shipped inside the API project (`apps/api/Modules/Jobs`)
and run as a separate deployed process off the **same API image** with `APP_ROLE=worker` — see
`dokploy.yml`.

`apps/old-front` was retired on 2026-08-22 (tag `old-front-final`).
All frontend work happens in `apps/front`; the retired app's source lives only at tag `old-front-final`, not in this tree.

### Backend Architecture (Vertical Slice, Domain-First)

The backend follows **Vertical Slice Architecture** using a **domain-first** module layout:

```
apps/api/Modules/<Domain>/
├── Entities/                     # EF Core entities for the domain
├── Services/                     # Domain services (load, call entity, save)
├── Seeders/                      # Seeders for the domain
├── Permissions/                  # Permission definitions (used by seeder)
├── Endpoints/                    # Minimal API mappings (by route scope)
└── Handlers/                     # Request handlers (CQRS-lite)
    ├── Anonymous/                # Public/auth-free handlers
    ├── Staff/                    # Staff-only handlers
    └── Tenant/                   # Tenant-scoped handlers
```

**Key Patterns:**
- **CQRS-lite**: handlers per operation (create/find/get/update/delete)
- **Minimal APIs**: endpoints map routes and attach filters/permissions
- **FluentValidation**: automatic body/query validation via endpoint extensions
- **Response Format**: errors return RFC 7807 via `TypedProblems.*`; Create success → 201 `Created<T>` with entity DTO; Update success → 200 `Ok<T>` with entity DTO; Delete/action-only success → 200 `Ok<ApiResponse>` with message + translationKey
- **Namespace discipline**: `IDE0130` is treated as error — file namespace must match its folder path

**Finding Backend Code:**
- Domain modules (preferred): `apps/api/Modules/<Domain>/` (e.g. `Auth`, `Users`, `Invitations`)
- Legacy (migration in progress): `apps/api/Modules/{Shared,Staff,Tenant}/` (do not add new code here unless you're migrating existing slices)
- Cross-cutting utilities/middleware: `apps/api/Lib/`
- Infrastructure services (email, storage, etc.): `apps/api/Infrastructure/`

### API Module Structure Rules

For the complete module structure rules (module organization, junction entities, infrastructure placement,
slice boundaries, permission enforcement, vertical slice design principles, and decision tree), see:
[`docs/guides/api-module-structure.md`](docs/guides/api-module-structure.md)

**Rich domain (owner decision 2026-12-09):** a rule about one entity is a method or specification on that entity,
the slice only loads, calls it and saves; entities carry no EF attribute. Rules, examples and the reviewer checklist:
[`docs/guides/domain-model.md`](docs/guides/domain-model.md). Domain terms: [`docs/guides/glossary.md`](docs/guides/glossary.md).

**Key principles (always apply):**
- Domain-first modules: `apps/api/Modules/<Domain>/` — route scope expressed via handler folders + endpoint groups
- Junction entities live with their **primary entity**'s domain
- Pure junction entities use a composite primary key made from their foreign keys; do not inherit
  `BaseAttributes`, do not add a surrogate `id`, and do not add `is_deleted`/`deleted_at`.
  Unassignment hard-deletes the junction row; history belongs in audit logs.
- Infrastructure services go in `Infrastructure/`, domain services in `Modules/<Domain>/Services/`
- Split by actor (Staff/Tenant) when auth/security boundary differs; share handler when only permission differs
- Enforce permissions at the route level with `.WithPermission()` (Pattern 1, preferred)
- `AGENTS.md` + its referenced guide files are the single source of truth for architecture rules

### Architecture Details

For detailed documentation on business rules, database layer, authentication, and i18n, see:
[`docs/guides/architecture-details.md`](docs/guides/architecture-details.md)

For the social accounts master key (`SOCIAL_ACCOUNTS_MASTER_KEY`), the boot canary that
verifies it, its one structured pass log line, and the OpenAPI generation path where the
canary is skipped, see: [`docs/guides/social-accounts.md`](docs/guides/social-accounts.md)

For upload admission control (durable byte budgets reserved atomically before a file is
opened) and the `UploadAsset` lifecycle with atomic reference transitions (no TOCTOU
deletes), see: [`docs/guides/uploads.md`](docs/guides/uploads.md)

**Key facts (always apply):**
- Staff/Tenant mutual exclusivity: a `User` can only have accounts of ONE scope type (Staff or Tenant/Project, never both); suspended accounts still count
- PostgreSQL 18 with UUID v7 PKs, soft deletes (`IsDeleted`), and audit tracking
  (`CreatedAt`/`UpdatedAt`/`DeletedAt`) for normal entities via `BaseAttributes`;
  pure junction entities use composite foreign-key primary keys with manual timestamps instead
- Session-based auth via `X-Session-Token`; permission-based authorization via `PermissionFilter`
- Middleware order: response compression → security headers → exception handler → forwarded headers → HTTPS redirection (skipped in Testing) → CORS response headers → global rate limit → validated-session partition → email partition → rate limiter → CORS → static files. Tenant, session and staff checks are endpoint filters, not middleware.

### Frontend Architecture (`apps/front` — TanStack Start)

`apps/front` is the only frontend under development and the only one deployed. The normative
guides are:

[`docs/guides/front/index.md`](docs/guides/front/index.md) — stack, commands, layout, and how
front is organized.
[`docs/guides/front/conventions.md`](docs/guides/front/conventions.md) — rendering strategy,
server-function boundary, URL state, error views/logout, mutation feedback ownership, route-local
file naming, and the owner-ratified product UI design preferences.
[`docs/guides/front/context-chunk-isolation-guard.md`](docs/guides/front/context-chunk-isolation-guard.md)
— the context chunk isolation build gate: how it detects contexts, and the hand-maintained
inventory that adding, renaming, moving, or deleting a React context must update.

**Routing:** routes are declared in the virtual route config `apps/front/src/routes.ts` (not
file-based discovery); `routeTree.gen.ts` is generated. A route-local file that must not become a
route is prefixed with `_`.

**State Management Strategy:**
```
Server State     → TanStack Query (API data, caching, mutations)
Global State     → Zustand (UI state — `apps/front/src/lib/store/ui-store.ts`)
URL State        → TanStack Router search params, snake_case keys (q, sort_id, sort_order, cursor, size)
Form State       → React Hook Form + Zod
```

**Key rules (always apply):**
- Marketing and auth surfaces are SSR; authenticated surfaces are CSR (`ssr: false`) and fetch
  application data in the browser via TanStack Query + the Kiota client
- Never fetch authenticated domain data in a server loader or a server function
- `createServerFn` is for frontend-server concerns only (cookie read/write, the session-setting
  login call, i18n resource loading). It is **not** a BFF, and it must never return a raw cookie or
  session token
- URL query parameter names stay snake_case (see the API contract naming split below)
- Only `401` on an authed surface triggers logout; a `401` on the auth surface shows the auth error
  view without logging out; `403` never logs out

### RFC 7807 + Frontend Logout Semantics (Do Not Regress)

**Backend invariants:**
- Error responses must be RFC 7807 `application/problem+json` via `TypedProblems.*` and the `App*HttpResult` types.
- `422` is for validation problems and must include `errors: Dictionary<string, string[]>` with stable keys.
- A JSON body that omits a `required` member is rejected during binding, before FluentValidation. `RouteHandlerOptions.ThrowOnBadRequest` (set once in `AddWebServices`) plus the global `CustomExceptionHandler` answer it as the same `422` + validator-shaped `errors` keys (`Body`, `TimeZone`, …) — never a bare `400`, and never a per-endpoint exception (#2261).
- `401` must be reserved for **invalid/missing session** only (frontend treats `401` as "logout now").
- Tenant header issues should not return `401` (use `400`/`422` as appropriate).
- Never log secrets: do not log `X-Session-Token` (or any session token value) in any log level.

**Frontend invariants:**
- Only `401` triggers centralized logout; `403` must not log users out.

### API Routes & Endpoint Path Design

For the complete route design guide (staff/tenant/anonymous route structures, design principles,
route constants, handler naming conventions, and adding new domain slices), see:
[`docs/guides/api-route-design.md`](docs/guides/api-route-design.md)

For endpoint rate-limit buckets, policy assignment, opt-out rules, and environment knobs, see:
[`docs/guides/api-rate-limiting.md`](docs/guides/api-rate-limiting.md)

For route parameter conventions (no route constraints, ID validation pattern), see:
[`docs/guides/api-route-parameters.md`](docs/guides/api-route-parameters.md)

**Key principles (always apply):**
- Staff API: `/staff/...` with explicit `{tenantId}` in path
- Tenant API: `/...` (root) with implicit tenant from `X-Tenant-Id` header
- Anonymous: `/auth/...`, `/invitations/...`
- Symmetry: same resource names in both APIs (`users`, `invitations`, `posts`)
- Handler suffixes: `*ForStaff`, `*ForTenantAsStaff`, `*ForTenant`, `*Anonymous`
- **Never** use route constraints (`:guid`, `:int`) on ID parameters — validate with `Guid.TryParse` in handlers; malformed ID → `BadRequest` (400), entity not found → `NotFound` (404)
- **API contract naming split**:
  - Internal .NET symbols stay **PascalCase** (`UpdatedAt`, `SortId`, `UserId`)
  - Database column names stay **snake_case** via EF mappings (`updated_at`)
  - JSON body/response fields stay **camelCase** unless a deliberate contract migration says otherwise
  - URL/query parameter names use **snake_case** (`sort_id`, `sort_order`, `updated_at`)
  - Multi-word wire-format option values also use **snake_case** (`created_at`, `user_account_count`)
  - Never use collapsed lowercase wire values like `updatedat`

## Frontend Coding Standards

Frontend work means `apps/front`. It uses `@base-ui/react` primitives wrapped by a local
`src/components/ui/*` layer (`cva` + `tailwind-merge`) on **Tailwind v4** — no MUI, no `sx`, no
HeroUI. The normative sources are
[`docs/guides/front/index.md`](docs/guides/front/index.md) and
[`docs/guides/front/conventions.md`](docs/guides/front/conventions.md); the latter carries the
owner-ratified product UI design preferences (elevation, radius, destructive-action placement,
primary-CTA consistency, tables, selection mode, empty/error states, navigation).

Additional repo-specific preferences for AI assistants (to reduce review churn):
[`docs/guides/ai-agent-preferences.md`](docs/guides/ai-agent-preferences.md)

The product's design language (tokens, the `components/ui/*` layer, interaction conventions, dark
mode, i18n/copy rules, and the guards that enforce them) is distilled in the root
[`DESIGN.md`](DESIGN.md), written for designers and agents who must match the product without
reading the code.

**Shared UI rules (HARD, from radan-ui):** defined once in radan-ui and linked here, never copied. They apply in full
to every UI change in `apps/front`:

- [radan-ui binding rules index](https://github.com/radandevist/radan-ui/blob/main/docs/rules/README.md): the one link to every shared UI rule (visual consistency, composition, skeletons, mobile feel, navigation, forms, motion, and any added later).

PublyApp depends on `@radandevist/radan-ui` (pinned in `apps/front/package.json`). The installed package ships the rule files, index included, at `apps/front/node_modules/@radandevist/radan-ui/docs/rules/`. Moving the front to the package's rule files is part of [#2380](https://github.com/PublyApp/publyapp/issues/2380) (finish adopting radan-ui); until then the link above points at the radan-ui `main` branch.

PublyApp's own application of these rules (which local components are already compounds): [`docs/guides/composition.md`](docs/guides/composition.md).

**Key principles (always apply):**
For the complete list of custom lint rules with severity and source, see [`docs/guides/lint-rules.md`](docs/guides/lint-rules.md).

- Compose UI from the local `apps/front/src/components/ui/*` wrappers over Base UI primitives; style with Tailwind utility classes through `cn()` (`apps/front/src/lib/utils.ts`). Do not reach into Base UI protected/internal APIs.
- Design-token discipline is machine-checked — `pnpm --filter front check:design-system` runs in `just ci-front` and in `pnpm --filter front test`.
- Every z-index utility in `apps/front/src` must route through the `--publy-z-*` scale — machine-checked by the z-index guard's fixture-suite live-tree scan, which runs inside `pnpm --filter front test` (part of `just ci-front`); the standalone `pnpm --filter front check:zindex` CLI runs the same guard on demand. See [`docs/guides/front/z-index-guard.md`](docs/guides/front/z-index-guard.md) for the invariant, the mechanism, and the explicitly stated out-of-scope gaps.
- Every production `<Trans>` call site under `apps/front/src` must have a spec in the real-`<Trans>` render guard (`src/lib/i18n/trans-render.guard.test.tsx`, pinned into CI) — a new call site without one turns the suite red naming `file:line`. A spread-only `<Trans {...props} />` IS discovered (not a blind spot); the only residual gap is a `Trans` re-exported through a local module. Boundaries are pinned by tests — see [`docs/guides/front/conventions.md`](docs/guides/front/conventions.md) ("<Trans> render guard").
- No `Array.reduce()` — use `find`, `filter+map`, `for...of`, or `Object.groupBy` (enforced by `publy/no-array-reduce`).
- Never import dayjs directly in components (enforced by `publy/no-direct-dayjs-in-components`).
- No IIFEs — extract a named function or compute the value with preceding statements (enforced by `publy/no-iife`).
- React Hook Form + Zod for form validation; go through the front form/field wrappers rather than wiring `register()` onto raw inputs.
- Loading/empty/error states use the front state components (`state-surface.tsx`, the adapter over radan-ui's `EmptyState` / `ErrorState`) and radan-ui's `Bone` for placeholder shapes — never ad-hoc conditional rendering per page. The library also ships `BoneLine`, `BonePill`, `BoneText` and `BoneRegion`; `BoneRegion` (aria-busy region + hidden loading status) is not adopted yet, so do not describe it as in use.
- **Entity images and avatars:** preserve the real image when one exists and keep the intended aspect ratio. When there is genuinely no image, an **entity identity** surface — a person or an organization — falls back to initials on a deterministic, name-hashed colour from the `--publy-avatar-1`…`--publy-avatar-8` palette with `--publy-avatar-foreground` text (`paletteIndex()` in [`apps/front/src/components/ui/avatar-initials.ts`](apps/front/src/components/ui/avatar-initials.ts), applied via [`apps/front/src/components/ui/person-avatar.tsx`](apps/front/src/components/ui/person-avatar.tsx)). That colour is **identity, not decoration**: it is what distinguishes two photoless people in the same list and makes one person recognizable across a table row, a drawer, and the account menu — a uniform grey column carries no information at all. The palette is WCAG-pinned against fixed white text and deliberately theme-invariant, so do **not** swap it for muted tokens, and do **not** give it an `html.dark` counterpart (see `THEME_INVARIANT_TOKENS` in [`apps/front/scripts/guards/check-design-system.ts`](apps/front/scripts/guards/check-design-system.ts) and the contrast guard in [`apps/front/src/styles/avatar-fallback-contrast.test.ts`](apps/front/src/styles/avatar-fallback-contrast.test.ts)). Neutral muted tokens remain correct for fallbacks that are **not** entity identity. Build on the stable `Avatar`/`AvatarImage`/`AvatarFallback` primitive layer in [`apps/front/src/components/ui/avatar.tsx`](apps/front/src/components/ui/avatar.tsx), whose image preserves a square cover crop and whose bare fallback stays neutral for those non-identity consumers. **front has no `<Image>` primitive** — do not import one, and do not invent one as a side effect of another task; if a non-avatar content-image need appears, raise it as its own change rather than sprawling raw `<img>` tags. Raw `<img>` is acceptable only for the brand wordmark/logo and inline SVGs, as it is used today in the layouts.
- **UI PR evidence (owner rule):** every UI PR carries annotated screenshots posted before the merge request, and a redesign screen is measured against its prototype (≥ 97 % fidelity score, side-by-side captures) **before** its code review. Full rule and method: [`docs/guides/front/ui-pr-evidence.md`](docs/guides/front/ui-pr-evidence.md).
- **Visual consistency:** the shared radan-ui rule is linked in « Shared UI rules » above. PublyApp applies it to `card.tsx`, `badge.tsx`, `toaster.tsx` and `state-surface.tsx`; loading placeholders compose radan-ui's bones; the product's design language is in [`DESIGN.md`](DESIGN.md).
- **React Doctor HARD gate:** a PR must not leave any React Doctor finding in a file it changes. Run `just react-doctor` before pushing. CI enforces this via `.github/workflows/ci.yml` (`--scope files --blocking warning`). Full guide: [`docs/guides/react-doctor.md`](docs/guides/react-doctor.md).
- **Route data preload is enforced by a guard (#2340, supersedes #1552/#1560):** every authenticated route whose page renders query data warms it through a fire-and-forget client `loader` calling `preloadRouteQueries` with one spec shared with the page. `apps/front/src/lib/query/route-loader-query-key-guard.test.ts` enforces both directions over the route's import graph (a loader never warms a key the page does not use; no page query is left cold) and fails loud on anything it cannot resolve. The only exemptions are `// preload-exempt: <reason>` markers and the route-keyed closed-drawer table. It runs in the design-guards lane and in CI via `ci.yml` → job `front-build` → step "Test front (non-vitest report-all)". See [`docs/guides/front/conventions.md`](docs/guides/front/conventions.md) §"Route data preload (#2340)".
- Bulk-action items on list-page selection menus always render — never `disabled`, never conditionally hidden by per-row eligibility; ineligible clicks show an i18n toast. The trigger button gates on `BULK_ACTION_MAX_COUNT`. See [`docs/guides/bulk-action-ux-conventions.md`](docs/guides/bulk-action-ux-conventions.md) (its backend/UX policy is normative; its old MUI-era `apps/old-front` code snippets died with that retired app).

`apps/old-front` was retired on 2026-08-22 (tag `old-front-final`). The MUI/`sx` standards that governed it are archived, not deleted as guidance — see git history or that tag for the retired patterns.

**Enabled `publy/*` lint-rule scopes** (the configuration sets each of these to `error`):

- All linted JavaScript/TypeScript: `no-array-reduce`, `no-iife`,
  `prefer-specific-lodash-imports`, and
  `no-manual-response-message-translation`.
- `no-console-in-source`: source files under `apps/front/src` and `packages/shared-ts`, excluding tests/specs and CLI files.
- `no-direct-dayjs-in-components`: TSX files under `apps/front/src` `components/`, `_parts/`, `_components/`, or `routes/` source paths.
- `no-raw-mui-textfield-register`, `no-native-html-in-mui-surfaces`, `no-raw-img-in-product-surfaces`: **deleted** with #1172 — their only target was the retired `apps/old-front` (MUI). The raw `<img>` policy for front above is a review rule, not a lint rule.

`publy/no-op` is off; `publy/arrow-function-components` is enforced at `error` in front
(#1210): arrow components; class methods stay methods — `this` binding.

## Languages — C# and TypeScript only

Every program in this repository (application code, tests, build/CI scripts, guards, servers,
hooks, tooling) is C# (`.cs`) or TypeScript (`.ts`, `.tsx`). Never add `.js`/`.mjs`/`.cjs`/`.jsx`/`.mts`/`.cts`,
shell, Python or PowerShell programs. Configuration and data files (JSON, XML/MSBuild, YAML,
Markdown, CSS, `.env*`, Dockerfile, justfile…) are not programs. Shell is tolerated only as
one-line glue that calls a tool or a `.ts` script (just recipes, CI `run:` steps, Dockerfile `RUN`,
git hooks). A short, closed list of shell scripts with logic stays shell (git hooks, the Claude
session hook, Dockerfile `RUN` in images without Node). Owner rule, full text and exceptions: [`docs/guides/languages.md`](docs/guides/languages.md).

## JavaScript/TypeScript Conventions

**Key principles (always apply):**
For the complete list of custom lint rules with severity and source, see [`docs/guides/lint-rules.md`](docs/guides/lint-rules.md).

- Prefer targeted `lodash/*` helpers over built-in JavaScript methods when the lodash helper provides safer runtime handling for nullish or invalid inputs
- Import specific helpers such as `lodash/map`, `lodash/trim`, `lodash/isEqual`, and `lodash/capitalize` instead of the full `lodash` package (enforced by `publy/prefer-specific-lodash-imports`)
- **pnpm catalog (HARD, owner 19/11/2026):** the rule is the shared [pnpm catalog rule](https://github.com/radandevist/conventions/blob/main/rules/catalog.md)
  — one declaration per shared version, named catalogs for platform variants, `pnpm.overrides` pins exact and
  outside every catalog, single-workspace dependencies left local. This repo enforces it with
  `pnpm check:catalog` (`conventions catalog`, in `just ci` and CI); `apps/front/scripts/guards/assert-pinned.ts`
  resolves `catalog:<name>` like `catalog:`.

**Admission (catalog rule).** Retired by [#2614](https://github.com/PublyApp/publyapp/issues/2614): the bespoke
test that enforced this rule (an owner-mandated exception to the « Bespoke guard admission » hard rule, owner
decision 2026-11-19; red on develop `8bef72c82`, green after [#2447](https://github.com/PublyApp/publyapp/issues/2447))
is replaced by `conventions catalog`, which carries the same invariant and its own tests in the exact-pinned
`@radandevist/conventions` package. `assert-pinned.ts`'s `catalog:<name>` support is repo tooling, not a policy
assertion.

**Admission (tenant predicate guard).** `apps/api/Lib/Architecture/TenantPredicateGuard.Spec.cs` (and the `RequireTenantScope` specs that pin its companion helper) is an owner-mandated exception to the « Bespoke guard admission » hard rule below (owner request in issue [#2460](https://github.com/PublyApp/publyapp/issues/2460), step 3, 21/11/2026). Red/green proof: before the guard, adding `&& p.TenantId == tenantId` to the `where !p.IsDeleted` clause of the `from p in this._DbContext.Post.AsNoTracking()` query in `PostService.FindForTenantAsync` (`PostService.cs`, around line 251) builds and passes the whole suite (the global tenant filter already scopes it, so the predicate is silent duplication); with the guard, that same line fails `ItShouldFindNoUnlistedHandWrittenTenantPredicateOnAFilteredEntity`, and removing a listed predicate fails it too (stale entry). Replay: add the line, run `dotnet test --filter FullyQualifiedName~TenantPredicateGuardSpec` in `apps/api/Tests`, revert. Invariant: tenant scoping lives in one place (`AppDbContext.TenantFilterName`). Maintenance cost: one ~225-line Roslyn syntactic scan plus an exact allow-list (file, predicate text, count, reason; three entries today), updated whenever a justified predicate is added or removed. Why not an existing tool: no compiler or EF analyzer flags a redundant predicate on a filtered entity; a behavioural two-tenant test proves isolation but cannot forbid duplication. Retirement condition: the allow-list holds only the justified ones (the platform job, the staff project count and the two `PermissionService` `UserAccount` columns); the pending step is to move the rule to an analyzer in `packages/lint-cs` or an EF interceptor test, after which this spec is deleted.
**Admission (live tenant membership guard).** `apps/api/Lib/Architecture/LiveTenantMembershipGuard.Spec.cs` (issue [#2674](https://github.com/PublyApp/publyapp/issues/2674)), same owner-mandated duplication rule as the tenant predicate guard. Red/green proof: adding `&& ua.Scope == AccountScope.Tenant` back to the `AccountProfileService` tenant-member query (which now uses `UserAccount.IsLiveTenantMembership`) fails `ItShouldFindNoUnlistedHandWrittenTenantScopeComparison`; reverted, it passes. Replay: `dotnet test --filter FullyQualifiedName~LiveTenantMembershipGuardSpec` in `apps/api/Tests`. Invariant: the live tenant membership rule lives in `UserAccount.IsLiveTenantMembership` only. Maintenance cost: one ~120-line Roslyn syntactic scan plus an exact per-file allow-list (file, count, reason), updated when a justified comparison is added or removed. Why not an existing tool: no analyzer knows this domain rule. Retirement condition: an analyzer in `packages/lint-cs` enforces it, then this spec is deleted.

**Admission (usable rule guard).** `apps/api/Lib/Architecture/UsableRuleGuard.Spec.cs` (issue [#2737](https://github.com/PublyApp/publyapp/issues/2737)), same owner-mandated duplication rule as the live tenant membership guard (the issue asks for the guard). Critical invariant: who may act in a tenant. The usable-account rule (`UserAccount.IsUsable`) and the usable-tenant rule (`Tenant.IsUsable`) live on the entities only; a forgotten term in an inline copy is exactly [#2685](https://github.com/PublyApp/publyapp/issues/2685) (a deleted membership picked for impersonation). Red/green proof put `&& ua.Status != AccountStatus.Suspended` back in the `AccountProfileService` tenant-member query: `ItShouldFindNoUnlistedHandWrittenUsableAccountComparison` fails; replace `.Where(Tenant.IsUsable)` by `.Where(t => !t.IsDeleted && t.Status == TenantStatus.Active && ...)` in the single suspend of `TenantAsStaffService`: `ItShouldFindNoUnlistedHandWrittenUsableTenantShape` fails (both run observed 10/12/2026); reverted, the whole `UsableRuleGuardSpec` passes. Replay: `dotnet test --filter FullyQualifiedName~UsableRuleGuardSpec` in `apps/api/Tests`. Maintenance cost: one ~200-line Roslyn syntactic scan plus an exact per-file allow-list (file, count, reason; five account entries today, none for the tenant shape), updated when a justified comparison is added or removed. Allow-list justification (admission rule 5, not staging): the `PermissionService` and `FullAccessRoleQueries` entries are owner-scoped to [#2689](https://github.com/PublyApp/publyapp/issues/2689) in the issue itself; the three others test the account term alone (a conflict check, an atomic suspend precondition, the effective-status filter) and would change behaviour if the user terms were added. Why not an existing tool: no analyzer knows this domain rule, and a behavioural test cannot forbid a copy. Named blind spots: patterns (`is not AccountStatus.Suspended`), `using static`, a tenant shape split over two `where` clauses, and raw SQL. Retirement condition: an analyzer in `packages/lint-cs` enforces it, then this spec is deleted.

**Admission (commit identity guard).** `packages/scripts-ts/src/check-commit-identities.ts` with its allow-list `commit-identity-allow-list.json`, wired into `.husky/commit-msg` and the `Reject commit identities off the allow-list` step of the `gate` job in `ci.yml` (issue [#2811](https://github.com/PublyApp/publyapp/issues/2811)); owner request 11/12/2026, after an agent committed as `x <x@x>` and the squash of [#2627](https://github.com/PublyApp/publyapp/pull/2627) turned that author into a `Co-authored-by` trailer on develop. Critical invariant: only identities on the allow-list may be the author, committer or co-author of a commit that reaches develop, because the repository is public and GitHub lists the account behind an unknown e-mail as a contributor of the project, in a history that cannot be rewritten. Red/green proof (tests in `check-commit-identities.test.ts`, temporary git repositories): a fixture commit authored by `x@x`, committed by `x@x` or carrying `Co-authored-by: x <x@x>` fails with exit 3 and the fix text; an identity with two `<...>` is refused; the owner, Claude, Dependabot and the GitHub web committer pass. Replay: `pnpm --filter scripts-ts exec vitest run src/check-commit-identities.test.ts`. Maintenance cost: a ~200-line script, a ~135-line pure policy module, a ~370-line test file and a five-entry JSON list (e-mail or `*` pattern, with a reason), edited when a new person or bot legitimately commits. Why not an existing tool: the GitHub ruleset rule « Restrict commit metadata » (author and committer e-mail patterns) is documented as available to organizations on a GitHub Enterprise plan only, and this repository is on the Free plan; no maintained action was found that checks author, committer and trailers against a list, and a hook alone is skipped by `git commit --no-verify`. Named blind spots: an e-mail is not authenticated (anyone can set the owner's e-mail; only signed commits would fix that); the step runs on `pull_request` only, so `merge_group` and `push` runs rely on the PR run being required first; the PR title and body, which become the squash message, are not checked by this guard (the `Co-Authored-By` trailer step covers the trailer part). Retirement condition: the repository moves to a plan with the ruleset rule, which then replaces both the hook and the CI step (delete the script, the list, the step and this paragraph).

**Admission (request tenant id guard).** `apps/api/Lib/Architecture/RequestTenantIdGuard.Spec.cs` (issue [#3100](https://github.com/PublyApp/publyapp/issues/3100), whose checklist asks for an architecture test that refuses a new hand-written copy), same owner-mandated duplication rule as the guards above. Critical invariant: the tenant id of a request is parsed in one place, `IRequestAuthContext.GetRequiredTenantId()`, so no handler can answer a malformed id its own way or skip the check. Red/green proof: putting `if (!Guid.TryParse(authContext.TenantId, out var tenantId)) { throw ... }` back in `FindProjectsForTenant` fails `ItShouldFindNoHandWrittenParseOfTheRequestTenantId` naming the file and line (53 such copies existed before this change); reverted, it passes. Replay: `dotnet test --filter FullyQualifiedName~RequestTenantIdGuardSpec` in `apps/api/Tests`. Maintenance cost: one ~80-line Roslyn syntactic scan, no allow-list (every copy was moved, so there is no exception to maintain). Why not an existing tool: no analyzer knows this rule and a behavioural test cannot forbid a copy. Named blind spots: another name for the context and a copy through a local variable. Retirement condition: an analyzer in `packages/lint-cs` enforces it, then this spec is deleted.

## C# Coding Standards

For the complete C# coding standards (null checking, LINQ, async/await, handler architecture,
DTOs, service layer, DI rules, API responses, formatting, and more), see:
[`docs/guides/csharp-coding-standards.md`](docs/guides/csharp-coding-standards.md)

For FluentValidation conventions (shared extension methods, pagination validators, encrypted-ID queries), see:
[`docs/guides/validator-conventions.md`](docs/guides/validator-conventions.md)

For the repo-wide .NET project layout (placement under `apps/` vs `packages/*-cs`, co-located `*.Spec.cs` tests, the `Tests/` runner shell, `PublyApp.*` naming, and centralized `Directory.Build.props`/`.targets`/`Directory.Packages.props`), see:
[`docs/guides/dotnet-project-layout.md`](docs/guides/dotnet-project-layout.md)

**Key principles (always apply):**
For the complete list of custom lint rules with severity and source, see [`docs/guides/lint-rules.md`](docs/guides/lint-rules.md).

- Pattern matching for null checks (`is null` / `is not null`, never `== null`) (enforced by `PUBLY0008`; expression-tree/`IQueryable` contexts are exempt — `is null` is a CS8122 error there)
- **Never** use `?? throw` — use traditional `if` guard clauses for null-then-throw patterns (enforced by `PUBLY0002`)
- **Never** use the null-forgiving operator (`!`) in production code — always handle null explicitly with guard clauses or safe accessors like `GetRequiredId()` (enforced by `PUBLY0001`)
- Private members are `_PascalCase` (`IDE1006`) and every member reference is qualified: `this.` for instance, `ContainingType.` for static (enforced by `PUBLY0012`; see [`csharp-coding-standards.md`](docs/guides/csharp-coding-standards.md#member-access-and-private-naming))
- Guard clauses (flat `if`/early return) over `switch` expressions when handling discriminated union error results from services
- Query syntax for database LINQ queries; method syntax only for terminal ops
- Handlers orchestrate, services implement (no DbContext in handlers)
- Handler entrypoint method is `Handle` (never `HandleX`); handler class is `public sealed class <Operation>`; HTTP `Body`/`Query`/`Result`/`Response`/`Item` + `*Validator` types are top-level siblings in the handler file, never nested — see [`docs/guides/csharp-coding-standards.md`](docs/guides/csharp-coding-standards.md)
- Request body DTOs use `JsonElement` with `Get*()` methods for FluentValidation compatibility
- In handlers, cache body DTO getter results in locals when they are used 2+ times or return parsing-sensitive values like `PatchField<T>`, trimmed strings, parsed timestamps, or parsed enums (enforced by `PUBLY0006`)
- All errors use `TypedProblems.*` (RFC 7807), never `TypedResults.Forbid()`
- Services MUST NOT depend on other services (only DbContext + infrastructure)
- Use `[Service]` attribute for DI registration; `{Action}{Domain}Args` records for 3+ params;
  update `apps/api/Lib/Architecture/ServiceArgsRecordConvention.Spec.cs` assertions when adding/refactoring these methods
- `PatchField<T>` for clearable nullable PATCH fields (see [`docs/guides/patchfield-pattern.md`](docs/guides/patchfield-pattern.md))
- Max 100 char line length; always use braces on control flow blocks
- "Find" prefix for list/collection retrieval (not "List")
- Staff handlers MUST use `*ForStaff*` service method variants (e.g., `GetTenantByIdForStaffAsync`) — base methods filter suspended entities (enforced by `PUBLY0007`)
- Handler HTTP wire-contract types (the `Body`/`Query`/`Result`/`Response`/`Item` siblings) must not carry a `Dto` suffix (enforced by `PUBLY0004`)
- For cursor/keyset pagination, see [`docs/guides/cursor-keyset-pagination-guide.md`](docs/guides/cursor-keyset-pagination-guide.md)
- For list pages with search/filter + cursor pagination + bulk actions, see [`docs/guides/list-pages-search-filter-cursor-pagination.md`](docs/guides/list-pages-search-filter-cursor-pagination.md)
- For bulk-action UX + backend conventions (always-render menu items, batched service queries, batched audit logs, mutation-hook split try/catch), see [`docs/guides/bulk-action-ux-conventions.md`](docs/guides/bulk-action-ux-conventions.md)
- **Validators**: use `JsonElementRules.*` extension methods (never inline validation chains) (enforced by `PUBLY0005`); inherit `OffsetPaginatedQueryValidator<T>`/`CursorPaginatedQueryValidator<T>` for pagination; inherit `EncryptedIdTokenQueryValidator<T>` for encrypted-ID + token queries
- **Never** use `ToLower()` / `ToLowerInvariant()` as a comparison or dispatch strategy; use
  `StringComparison.OrdinalIgnoreCase`, `StringComparer.OrdinalIgnoreCase`, or explicit
  case-insensitive parsers/dictionaries instead (enforced by `PUBLY0003`)

## Test Conventions

For full test conventions (file naming, BDD method naming, folder structure, imports), see:
[`docs/guides/test-conventions.md`](docs/guides/test-conventions.md)
For writing and debugging integration tests, see:
[`docs/guides/api-integration-tests.md`](docs/guides/api-integration-tests.md)

**Key rules:** `*.Spec.cs` suffix, `ItShould{Expected}{Connector}{Scenario}` method names (connector = `When`/`With`/`Without`/`For`), specs co-located with source, test infra in `Lib/Testing/{Fixtures,Helpers,Fakes}/`

**Bespoke guard admission (hard rule):** new repository-specific executable policy assertions —
including material extensions to existing guards — are forbidden by default. An exception is
admissible only when every criterion in
[`docs/guides/test-conventions.md`](docs/guides/test-conventions.md#bespoke-guard-admission-hard-rule)
is proved in the proposing PR. Reviewers must reject guards that do not qualify; do not automate
this admission rule with another guard or meta-guard.

**Front bug/regression paired red/green proofs:** a PR opts into this convention by adding or
modifying a proof under `apps/front/tests/proofs/<issue>/` (versionned, committed). The test that
proves a bug is present cannot stay in the normal suite — by construction it FAILS against the
corrected code — so the CI step `Verify paired red proofs` replays only declared proofs with inverted
semantics. The trace names the path and mutation that reproduces the red. This is not a universal
kept-red requirement for repository surfaces without a supported proof runner/location; they use
ordinary regression tests and review evidence. Full rule, legacy API trace form, and rationale in
[`docs/guides/test-conventions.md`](docs/guides/test-conventions.md) §"Paired Red/Green Proofs —
keeping the red test alive". Bespoke-guard admission evidence instead follows the fixture/temporary-
mutation rule in the hard admission section above.

## Common Workflows

For step-by-step checklists (adding features, updating API contract, adding entities, handling permissions), see:
[`docs/guides/common-workflows.md`](docs/guides/common-workflows.md)

**Quick reference:**
- After API contract changes: `just generate-client` (never modify `packages/client-ts/` manually)
- New entity: inherit `BaseAttributes`, implement tenant interface, add `DbSet`, `just db-add <MigrationName> && just db-migrate`
- New permission: checklist in [`docs/guides/common-workflows.md`](docs/guides/common-workflows.md) ("Adding a Permission")

## Project Conventions

For detailed conventions (route naming, API response format, validation, error handling, logger rules), see:
[`docs/guides/project-conventions.md`](docs/guides/project-conventions.md)

**Key rules (always apply):**
For the complete list of custom lint rules with severity and source, see [`docs/guides/lint-rules.md`](docs/guides/lint-rules.md).

- Backend routes use kebab-case; constants in `apps/api/Lib/Routes/Routes.cs` + per-module `Routes.<Domain>.cs` (backend), `apps/front/src/routes.ts` (frontend routes)
- Errors: `AppProblemDetails` (400/401/403/404/500) + `ValidationProblemDetails` (422) — both RFC 7807
- **Transparent failure causes (owner product rule, 2026-08-22):** every failure the backend persists or returns carries a human-readable cause and, where one exists, the next action — a `Failed`/`Paused`/`NeedsReconnect` row stores a sanitised `LastError`/cause (never a secret, never a stack trace), a job failure records the provider's classified reason, and a problem response names what went wrong in plain words. Never `Failed` with an empty reason, never a generic "something went wrong". Spec: `docs/records/2026-08-22-spec-epic-d-publishing-scheduling.md` §1.7; UI counterpart in `DESIGN.md` (error states).
- Frontend/Node: use `logger` from `@org/shared-ts/lib/logger` (not `console.*`) (enforced by `publy/no-console-in-source`)
- Frontend API errors: centralized via `ApiFailure` discriminated union — see [`docs/guides/frontend-error-handling.md`](docs/guides/frontend-error-handling.md)
- Frontend local mutation handlers must derive user-facing error text through `getFailureMessage(toApiFailure(error), ...)`; never translate `response-message` keys manually at the call site (enforced by `publy/no-manual-response-message-translation`)

## Development Environment

**Local access:** Frontend `localhost:5050` | API `localhost:5000` | Scalar docs `localhost:5000/scalar/v1` | Postgres `localhost:5454`
**Env vars:** `.env.example` is the only committed env file (the template).
`.env.development` is **gitignored**, is the only env file the API loads, and is used only for
Development or an unset host environment. `.env.production` may also be gitignored as a manually
imported personal reference, but is not consumed; deployed variables come from the active PaaS
configuration/secrets service (Dokploy today). Real env files must never be committed.
`AppEnvironment.Initialize()` validates the resulting runtime environment variables.
**.NET artifacts:** New .NET projects must output under a local `.artifacts/` directory.
Set `DotNetArtifactsRoot` in a project-area `Directory.Build.props` before importing the repo
root props; `Directory.Build.targets` enforces this during builds.

## Deployment

**The first-deploy operator record reports production live since 2026-07-20.** It records Dokploy
on a Hostinger VPS with the app observed in plain `docker compose` mode rather than Swarm:
GitHub → GHCR Docker images → Dokploy → Traefik SSL. `dokploy.yml` declares the service topology
but does not encode the selected Dokploy mode.

`.github/workflows/deploy-images.yml` publishes **three** image artifacts per release, all tagged
with the same commit SHA: `api` (from `apps/api/Dockerfile`, target `runtime`), `migrate` (same
Dockerfile, target `migrate`), and `front` (from `apps/front/Dockerfile`). They back four
declared services: the long-running `publyapp-api`, `publyapp-worker` (the **same API image** with
`APP_ROLE=worker`), and `publyapp-front`, plus the one-shot `publyapp-migrate`, which remains
exited after it finishes.

Production follows the `production` branch: after the owner approves the GitHub `production`
environment, `.github/workflows/deploy-production.yml` pushes `dokploy.yml` from a develop commit,
pinned to its SHA, over SSH with the environment secret `PRODUCTION_DEPLOY_KEY` (a ruleset lets only that deploy key write the branch), and Dokploy deploys the push (#2821). Never hand-edit that branch.

Operational docs: [`docs/deployment/production-deployment-design.md`](docs/deployment/production-deployment-design.md)
(why it is shaped this way), [`docs/deployment/production-deploy-runbook.md`](docs/deployment/production-deploy-runbook.md)
(migration gating + release checklist), [`docs/deployment/first-deploy-runbook.md`](docs/deployment/first-deploy-runbook.md)
(click-by-click, plus the traps that actually bit).

## OpenAPI Documentation

The committed `apps/api/openapi.json` is the source of truth for the API contract; it is regenerated after every API build (incremental) and by `pnpm openapi:generate`, and it drives TypeScript client generation. Interactive docs at `/scalar/v1` serve the runtime document.

## OpenAPI & Kiota Client Generation Safeguards

For the complete Kiota safeguards guide (JsonElement nullability, schema transformer,
client regeneration workflow, and TypeScript patterns), see:
[`docs/guides/openapi-kiota-safeguards.md`](docs/guides/openapi-kiota-safeguards.md)

**Key rules (always apply):**
- Required body fields: non-nullable `JsonElement` (not `JsonElement?`) for cleaner TypeScript types
- `[AsParameters]` query DTOs: never use `List<T>?` or custom `BindAsync`; use CSV `string?` + parser method for multi-value filters — see [`openapi-kiota-safeguards.md`](docs/guides/openapi-kiota-safeguards.md#query-dto-multi-value-filters)
- After DTO/endpoint changes: `just generate-client && pnpm --filter front typecheck`
- Use `createUntypedString()` / `createUntypedArray()` for request body fields in TypeScript

## Documentation Organization

`docs/` has exactly four directories: `guides/` (standing rules), `deployment/` (production
operations), `records/` (dated, write-once records named `YYYY-MM-DD-<type>-<topic>.md`, type from
spec/plan/review/audit/spike/analysis), and `assets/`. [`docs/README.md`](docs/README.md) is the
filing index; read it before creating a document.

- **Never** place a generated doc at the repo root, and never at the `docs/` root either — always in
  one of those four directories
- A new record goes to `docs/records/` under a `YYYY-MM-DD-<type>-<topic>.md` name; never create a
  new top-level `docs/` directory
- This file links guides/deployment docs for standing policy and may also link repository
  config/source files to anchor a rule. A `docs/guides/` file this file does not link is a record,
  not a rule
- Standing rules belong in this file or a `docs/guides/` file. Plans, reviews, audits, analyses and
  change notes are records: write them once, date them, and supersede rather than retro-edit them
