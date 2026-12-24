# Dependency health

How we keep vulnerable dependencies from landing or staying on `develop`.

## What Dependabot watches

`.github/dependabot.yml` — **security updates only** (owner decision, 2026-11-12, #2412). Every ecosystem sets `open-pull-requests-limit: 0`, so Dependabot opens no routine version-bump PRs; security updates ignore that limit and still open a PR when an advisory affects a dependency. Routine bumps are done on purpose, when a change needs them, not on a schedule. Label `technical-debt`; ecosystems watched:

- `npm` at `/` — covers the pnpm workspace (root `pnpm-lock.yaml` + `apps/*`/`packages/*`; GitHub maps pnpm to the `npm` ecosystem)
- `nuget` at `/apps/api`, `/packages/scripts-cs` and `/packages/lint-cs`
- `github-actions` at `/`

The `groups.minor-and-patch` block is kept so that, if version updates are ever turned back on, minor/patch bumps arrive as one PR; major bumps stay separate. All ecosystems use `commit-message.prefix: chore` + `include: scope`.

A dependency used by two or more workspaces is declared once, at its exact version, in the `catalog:` block of `pnpm-workspace.yaml` and referenced as `"<name>": "catalog:"` (AGENTS.md; platform-specific versions use the named catalogs `catalogs.web` / `catalogs.mobile`, referenced as `"catalog:web"` / `"catalog:mobile"` — [#2447](https://github.com/PublyApp/publyapp/issues/2447)); Dependabot updates the catalog entry, so a bump is one line instead of one per workspace. The rule is the shared [pnpm catalog rule](https://github.com/radandevist/conventions/blob/main/rules/catalog.md), enforced by `pnpm check:catalog` (`conventions catalog`, in `just ci` and CI; #2614) — pnpm's `catalogMode` only acts on `pnpm add`, there is no install-time equivalent. A dependency pinned by `pnpm.overrides` (root `package.json`) stays there, exact-pinned in every manifest and in no catalog: the override wins over any catalog entry, so a catalog bump for it would be inert — bump it in the override instead.

## When a Dependabot PR needs a human, and when it does not

Owner decision (2026-08-22, policy #1240):

- **Bot bumps with green CI are merged on CI alone.** A `dependabot[bot]` PR that passes every required check needs no linked tracking issue and no human review. The `Require Linked Issue` gate waives `dependabot[bot]` by that exact login (the waiver is keyed on the PR _author_ login, not the runner actor and not a label, and is enforced by `scripts/require-linked-issue.test.mjs` so it cannot be broadened to arbitrary bots). Merge a green minor/patch bump once CI is green.
- **Major bumps** open as a separate Dependabot PR (not grouped). These go through a normal human PR: review the changelog, run the affected suite (`just ci`), link the issue that tracks the major, and merge after review.
- **Generated-code bumps** (anything that regenerates client/server code — e.g. an OpenAPI/Kiota toolchain bump) go through a human PR too. CI only re-checks what is checked in; a bump that silently changes generated output must be eyeballed, and the diff (including `packages/client-ts`) reviewed before merge.
- **CI-touching bumps** — a Dependabot update to a `github-actions` ecosystem entry, or to any dependency referenced by a workflow (actions, container images, composite actions) — go through a human PR. The gate that validates CI is itself CI, so a self-approving bot change to the pipeline is not trusted to self-verify. Review the action diff, confirm the workflow still pins what the local gate reconciles, and merge after review.

Rule of thumb: green-and-boring (minor/patch, no generated code, no CI config) → bot merges itself; anything that changes contracts, generated artifacts, or the pipeline → human PR with linked issue and review.

## What CI audits

Dedicated required jobs run each npm graph once: `ci.yml::audit-production`
runs `dependency-audit.ts compare npm-prod` and `ci.yml::audit-development`
runs `compare npm-dev`, both at `moderate`. The script goes through
`packages/scripts-ts/src/npm-audit-runner.ts`, so every service error fails
closed and an unavailable audit stays bounded at 40 seconds for production or
120 seconds for development rather than letting pnpm retries hold an unrelated
job. Their local mirrors are `just ci-npm-audit-production` and
`just ci-npm-audit-development`.

The comparison is by delta (#2923): only an advisory absent from the base
blocks, inherited ones are printed as a warning, and a base that cannot be read
blocks every head finding. On a pull request the base is the first parent of
the checked-out merge commit (`HEAD^1`), which is the exact tree the merge
result was built on; the merge queue passes `merge_group.base_sha`. A clean
head skips the base audit, because it cannot tell new from old. The local gate
has no base, so `just ci-npm-audit-*` blocks every finding, like a develop push.

The .NET side is audited by **Audit .NET packages**
(`ci.yml::quality-dotnet`, mirrored locally by `just nuget-audit`) through the
same script (`dependency-audit.ts compare nuget`). It scans every tracked
`.csproj` (`git ls-files '*.csproj'` — seven projects, including `apps/apphost`,
which `PublyApp.slnx` deliberately omits, #1584) with `dotnet list package
--vulnerable --include-transitive`, parsed from machine-readable JSON because
`TreatWarningsAsErrors` turns the text format's NU1903 warning into a build error
before a grep could match it. The production deploy uses `compare
nuget-shipped` instead: that name limits the scan to `apps/api/PublyApp.Api.csproj`,
the only project the images ship, so test and tooling packages cannot block a
release (D3, #2923). It fails loud on anything it cannot fully inspect:
an unreachable registry, an unrestored project, unparseable output, or a listed
package carrying an empty `vulnerabilities` array (#1348 — output dotnet never
emits today) is exit 1 (`could not inspect … <cause>`), never a silent pass.
Its scan-set discovery is committed-csproj-only by design (see the boundary note
on `parseGitLsFilesCsproj`).

Proven working, both directions, on 2026-08-25:

- **RED:** a scratch project pinned to genuinely vulnerable versions
  (Newtonsoft.Json 12.0.1, RestSharp 106.6.5, SixLabors.ImageSharp 2.1.0) makes
  the guard exit 1 naming every package, severity, and advisory URL.
  (This closes the live-proof gap PR #1199 recorded — the advisory database now
  flags those versions.)
- **GREEN:** the repo tree audits clean — five projects inspected (seven today), zero
  vulnerable, exit 0.

The scan-set contract itself is spec-pinned: `parseGitLsFilesCsproj` (exported,
covered by `nuget-audit.test.ts`) parses the `git ls-files` output, so a
regression cannot silently shrink which projects get audited.

Rung-3 record (issue #1197): at the rung's start (base `1ea296005`, 2026-08-25)
the audit already reported **zero vulnerable packages** across all five projects (seven today),
and GitHub's Dependabot alert list for the repository was empty (0 open, all
ecosystems). Earlier findings were closed on `develop` by direct bumps and
transitive security pins — e.g. `System.Security.Cryptography.Xml` `10.0.10` for
the DataProtection chain (advisories GHSA-37gx-xxp4-5rgx / GHSA-cvvh-rhrc-wg4q)
and `SSH.NET` `2026.0.0` (NU1903) — recorded in the `Directory.Packages.props`
comments. **Exit condition for any future finding:** direct bump, or a transitive
pin in the `TransitiveSecurityPins` group of `Directory.Packages.props`, with
`just nuget-audit` re-run green; an accepted risk, if one is ever unavoidable, is
documented here with the alert ID, impact, and expiry — never silenced without
that note.

## Container images

The three runtime images — the api runtime, the api migrate target and the front runtime —
are scanned with Trivy, run from its official image pinned by digest
(`aquasec/trivy:0.76.2`, the digest being the script's single pinned constant) through
[`packages/scripts-ts/src/scan-images-with-trivy.ts`](../../packages/scripts-ts/src/scan-images-with-trivy.ts)
(OS and library vulnerabilities, `HIGH,CRITICAL`, unfixed ignored) right after
`ci.yml::e2e-build` builds them; any fixable finding fails the build through `exit-code 1`,
the SARIF evidence is uploaded as the `trivy-image-scan-<run_attempt>` artifact, and the
same scan prints a readable table in the job log. (That job also builds the
request-counter e2e sidecar, which is not a runtime image and is not scanned.) To clear a
finding, bump the offending base image digest (or the dependency that pulls it) in the
Dockerfile and re-run; routine image bumps are not done on a schedule, the same
security-only policy as Dependabot above. The same scan also runs in `trivy-weekly.yml`
every Monday at 03:00 UTC (and on demand) against the three runtime images rebuilt locally
from the selected ref — `develop` for the scheduled run, whichever ref a manual dispatch
selects — so an advisory disclosed against unchanged software turns that run red without
opening a PR or an issue.

## How to handle an alert

1. **Bump** the direct dependency (or its parent) so the vulnerable range is no longer pulled.
2. If a transitive cannot be reached by a bump, add a `pnpm.overrides` entry — document which alert it closes and why a bump is insufficient, and remove the override once upstream publishes a clean version.
3. Only as a last resort, document an accepted risk (alert ID, impact, expiry) — never silence without a written justification.

Same for NuGet: bump or override, never `ignore` without a note.

## Accepted risks

| Alert | Package | Severity | Accepted | Review / expiry |
|---|---|---|---|---|
| GHSA-vfj7-8cjw-p6xm | `braces` <=3.0.3 (stack exhaustion on deeply nested patterns) | high | 2026-10-14 (owner) | 2027-01-14 |
| GHSA-fc5q-39xc-vjpf | `picomatch` <=4.0.7 (ReDoS through single-branch repeated extglobs) | high | 2026-11-19 (owner) | 2027-01-19 |

GHSA-vfj7-8cjw-p6xm (`braces`):

- **Mechanism:** `pnpm.auditConfig.ignoreGhsas` in the root `package.json`, keyed on GHSA-vfj7-8cjw-p6xm only. Every other advisory still fails the audit.
- **Impact:** dev-only. `braces` is reached solely via the `shadcn` CLI devDependency, then `fast-glob`, then `micromatch`. It is never in the production graph, and the prod audit stays strict.
- **Reason:** no patched release upstream (`first_patched_version` is null; 3.0.3 is the latest).
- **Removal condition:** drop the ignore as soon as `braces` ships a fix, or `shadcn` is removed or vendored. Re-check by the review date at the latest.

GHSA-fc5q-39xc-vjpf (`picomatch`):

- **Mechanism:** the same `pnpm.auditConfig.ignoreGhsas` list, keyed on GHSA-fc5q-39xc-vjpf only. This id is ignored by **both** the dev and the production audit; every other advisory still fails both.
- **Impact:** build time only. `picomatch@4.0.7` is in the audited production graph because `apps/front` depends on `@tanstack/react-start`, whose build plugin `@tanstack/start-plugin-core` depends on it, as does `vite` (and dev tools such as `vitest`, `knip`, `lint-staged`). None of that code runs in the shipped front: `apps/front/src`, `server.ts` and the API never import it, and the runtime image prunes build dependencies. Exploiting it needs an attacker-controlled glob pattern passed to the build tooling. (React Native's `metro`/`jest-worker` only bring an older, unaffected `picomatch@2.3.2`.)
- **Reason:** no patched release upstream (patched versions: none; 4.0.7 is the latest).
- **Removal condition (checkable):** drop the ignore when `pnpm audit --prod` and `pnpm audit --dev` no longer report GHSA-fc5q-39xc-vjpf without it — i.e. `picomatch` ships a fix and `@tanstack/start-plugin-core` and `vite` resolve it. Re-check by the review date at the latest.

## How the #880 moderate advisories closed

Both moderate alerts tracked in #880 were already remediated on `develop` by the mechanisms
above; #880's closure adds the proof, not a new pin.

- **`@microsoft/kiota-http-fetchlibrary` (GHSA-396q-4vc8-28x9)** — closed by the direct exact
  pin: `apps/front/package.json` carries the patched
  `1.0.0-preview.111` (bump assessed in
  [`docs/records/2026-07-31-audit-kiota-cross-origin-redirect-header-leak.md`](../records/2026-07-31-audit-kiota-cross-origin-redirect-header-leak.md),
  landed with the Kiota 1.34.1 toolchain bump; `packages/client-ts/package.json` declares the rest of
  the pinned preview chain but not this fetch library). A pre-release patch line is acceptable here
  because the whole runtime chain is pinned preview-for-preview across both packages.
  This location claim is contract-checked by
  `packages/scripts-ts/src/dependency-health-pin-location.test.ts`, which reads the real manifests and
  fails when the doc names the wrong one. Guarded at runtime by
  `apps/front/src/lib/api-client/client-manager.redirect-scrub.test.ts`, which drives the real
  generated client through a cross-origin 302 and fails on any version in the vulnerable range.
- **`cross-spawn` (GHSA-ghv9-86vm-4v8m)** — Windows only. Locked at 7.1.2; every consumer's range accepts it,
  so there is no override and only the lockfile holds the floor. A regeneration that resolved a 7.0.x would
  fail both audits.
- **`nanoid` (GHSA-mwcw-c2x4-8c55)** — two root `pnpm.overrides` caps existed:

  - **`nanoid@<3.3.18 → ^3.3.18` STAYS** (restored in commit for #1625 round 2; it
    was removed in `ec7089c99` but that removal was a security regression,
    flagged in review). The sole remaining consumer is transitive:
    `postcss@8.5.25` declares `nanoid: ^3.3.16` (a range that **includes**
    `3.3.16`/`3.3.17`, which are vulnerable; the fix is `3.3.18`). Today the lock
    resolves `3.3.18` only because of this cap — without it a lockfile
    regeneration could drop back to `3.3.16`. The cap proactively holds the safe
    floor because `postcss`'s declared range can still resolve a vulnerable
    version. The production audit does not inspect this dev-scoped graph, but
    CI's separate bounded development-graph audit gate would detect a
    vulnerable resolution after the fact.
  - **`nanoid@>=4.0.0 <5.0.9 → ^5.1.16` REMOVED** (commit `ec7089c99`, issue
    #1623). The only direct declaration, `packages/shared-ts` `^5.1.16`, was also
    removed and no workspace source ever imported `nanoid`. After that removal,
    **no** consumer declares a range that can resolve `>=4.0.0 <5.0.9`: the only
    remaining `nanoid` in the tree is the transitive `3.3.18` under `postcss`, so
    the 4.x/5.x cap had nothing left to lift and was correctly dropped.

  **Verifiable removal condition for the `<3.3.18` cap** (judged on the _declared_
  range, not the resolved version): remove it only when **every** consumer that
  can reach `nanoid@3.x` declares a range whose lower bound is `>=3.3.18` (i.e. no
  declared range can resolve `3.3.16`/`3.3.17`) and the relevant CI audit still
  covers that graph. The dev audit already provides the detection backstop, but
  `postcss` still declares `^3.3.16`, so the range condition does not hold and
  the cap stays. Judging on the
  resolved version (`3.3.18` today) instead of the declared range is what caused
  the round-1 regression; do not repeat that mistake.

CI's production and development audit jobs stay the standing tripwires; run the
matching `just ci-npm-audit-*` recipe when triaging Dependabot alerts.

## How the `browserslist@<=4.28.6` cap was added

Two advisories cover `browserslist` with affected range `<=4.28.6`, patched in
`4.28.7`: `GHSA-c83g-rgw3-j3cx` and `GHSA-73wf-gq98-2v4g`. `browserslist` is
transitive under `apps/front`'s build toolchain and no workspace package
imports it, so the fix lands via a root override:

```
"browserslist@<=4.28.6": "^4.28.7"
```

**Verifiable removal condition** (judged on the _declared_ range, not the
resolved version): remove the override only when **every** reachable parent's
declared lower bound is `>=4.28.7` **and** both the production-graph and
full-graph audits stay green without it. Today the cap stays.

## How the package-wide `fast-uri` override was added

Four high-severity advisories affect `fast-uri`: `GHSA-5jgf-p345-68v8` (host
confusion via skipped IDN canonicalization on scheme-relative references),
`GHSA-fph4-wmhf-6fwf` (SSRF via repeated hostname percent-decoding),
`GHSA-f65p-4m7j-42xc` (SSRF via malformed IPv6 normalization), and
`GHSA-jqff-g426-hqxp` (host confusion via percent-encoded scheme
normalization). The version the lockfile resolved, `3.1.5`, was affected by all
four, and `3.1.6` is the first version patched against all four.

`fast-uri` is transitive under `apps/front`'s `@hookform/resolvers@5.9.1`, which
declares two independent optional peers, `ajv` and `ajv-formats`. The vulnerable
path is the direct one: `@hookform/resolvers` → `ajv@8.20.0` → `fast-uri`,
where `ajv`'s own manifest depends on `fast-uri: ^3.0.1` — a range wide enough
to resolve a vulnerable release. `ajv-formats@2.1.1` (peer `ajv: ^8.0.0`) adds
no separate path; it reuses that same peer `ajv`. No workspace package imports
`fast-uri` directly.

A direct bump is not available: `ajv@8.20.0` is already the latest published
release on the 8.x line, and its own declared dependency stays `^3.0.1` —
there is no newer `ajv` to bump to that raises the `fast-uri` floor. The fix
goes through a package-wide root override (it pins every `fast-uri` resolution
in the tree, not just a vulnerable range):

```
"fast-uri": "^3.1.6"
```

The lockfile resolves `3.1.7`, which covers the same four advisories; `3.1.6`
is the first common patched version cited by the audit.

**Verifiable removal condition** (judged on the _declared_ range, not the
resolved version): remove the override only when **no** reachable parent
depends on `fast-uri` at all, **or** every reachable parent declares a
`fast-uri` floor of `>=3.1.6` — and, in either case, both the
production-graph and full-graph audits stay green without it. Today
`ajv@8.20.0` still declares `^3.0.1`, so the override stays.

## How the `qs` override was raised to `^6.16.0`

Two moderate advisories affect `qs`, both named by the full-graph audit:
`GHSA-4mjr-xmp4-gh2g` (denial of service via an attacker-controlled `isBuffer`;
vulnerable `>=2.2.5 <6.16.0`) and `GHSA-x5fp-wj9c-mxmx` (array-limit bypass via
bracket-key comma parsing; vulnerable `>=6.14.2 <=6.15.3`). The version the
lockfile resolved under the previous `^6.15.2` override, `6.15.3`, was affected
by both, and `6.16.0` is the first version patched against both.

`qs` is **entirely transitive** and **dev-scoped**: no workspace package
declares or imports it. `pnpm -r why qs` shows a single dev entry point —
`apps/front` → `shadcn@4.22.1` → `@modelcontextprotocol/sdk@1.32.1` — but from
there `qs` is reached by more than one branch:

- `@modelcontextprotocol/sdk` → `express@5.2.1` → `qs` directly
  (`express` declares `qs: ^6.14.0`), **and**
- `@modelcontextprotocol/sdk` → `express@5.2.1` → `body-parser@2.4.0` → `qs`
  (`express` declares `body-parser: ^2.2.1`; `body-parser` declares
  `qs: ^6.15.2`),
- with `@modelcontextprotocol/sdk` → `express-rate-limit@8.5.2` re-entering the
  same `express@5.2.1` as a peer (`express: >= 4.11`), so both branches above
  appear again under it.

Both declared ranges — `^6.14.0` and `^6.15.2` — are wide enough to resolve a
vulnerable release, so pinning only one parent would not hold the floor. Because
the whole graph is dev-scoped, the CI production audit does not inspect it. The
separate bounded development-graph audit gate detects a vulnerable
resolution, while the override proactively holds the safe floor.

A direct bump is not available: `express@5.2.1` is the latest published release
and still declares `^6.14.0`, and its `body-parser@2.3.0` still declares
`^6.15.2`, so there is no parent upgrade that raises the `qs` floor to a patched
version. The fix is the package-wide root override, raised from `^6.15.2` to:

```
"qs": "^6.16.0"
```

**Verifiable removal condition** (judged on the _declared_ range, not the
resolved version): remove the override only when **no** reachable parent
depends on `qs` at all — for instance if `shadcn` stops pulling
`@modelcontextprotocol/sdk`/`express` — **or** **every** reachable parent
(`express` **and** `body-parser`, on each branch above) declares a `qs` floor of
`>=6.16.0`, and, in either case, both
the bounded production and development audit gates stay green without it. Today
`express@5.2.1` still declares `^6.14.0` and `body-parser@2.3.0` still declares
`^6.15.2`, so the override stays. Judge this on
the declared range: the lock resolving a patched `qs` proves nothing while the
override is the only reason it does.

## `apps/front` must not declare or auto-install `react-native` (#2445)

pnpm used to hand `apps/front` the `react-native` that `apps/mobile` installs (an optional peer of
`@radandevist/radan-ui` and `react-i18next`), so React Native tooling (metro, jest-worker) showed up
under the web front in the audit. `pnpm-workspace.yaml` is now the only workspace-level pnpm setting source
(root `.npmrc` removed; `apps/front/.npmrc` stays, it only sets `prefer-frozen-lockfile`) with `autoInstallPeers: false` and `dedupePeerDependents: false`; peers a
workspace needs are declared in its own `package.json`. Both settings are needed: with either one
alone the front resolves `react-native` again. This is a review-time check, not a bespoke guard
(guard admission criteria are not met): after any lockfile change, run

```bash
awk '/^  apps\/front:/{f=1;next} /^  [a-z]/{f=0} f&&/react-native/' pnpm-lock.yaml  # expect no output
```

This scans the `apps/front` importer block only (direct entries and their peer suffixes), not the full transitive closure. At the time of #2445 a walk of the front closure also found no `react-native`, metro or jest-worker; re-check that by hand if a new front dependency looks React Native related.

## How to run locally

```bash
node packages/scripts-ts/src/dependency-audit.ts compare npm-prod  # CI prod gate
node packages/scripts-ts/src/dependency-audit.ts compare npm-dev   # CI dev gate
AUDIT_BASE=HEAD^1 node packages/scripts-ts/src/dependency-audit.ts compare nuget  # delta vs a base
pnpm audit --prod --audit-level=critical  # today: passes (no critical in prod)
pnpm audit                              # full graph including dev

just nuget-audit                        # the NuGet gate CI runs (all seven csproj)

# Underlying commands the recipe wraps:
dotnet list apps/api/PublyApp.Api.csproj package --vulnerable --include-transitive
dotnet list packages/scripts-cs/PublyApp.Scripts.csproj package --vulnerable --include-transitive
```
