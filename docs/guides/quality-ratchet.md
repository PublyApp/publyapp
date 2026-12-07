# Quality gate, palier 1 (#2438)

The rule (zones, function cap, no zone may rise, PR size, review severity) is the shared package rule
[Code quality — palier 1](https://github.com/radandevist/conventions/blob/main/rules/quality.md); the local
summary is the AGENTS.md section
[Code quality — palier 1](../../AGENTS.md#code-quality--palier-1-hard-owner-decision-2026-11-18). A breach is a
**blocking QUALITY finding**.

- **Where:** `CI guard battery` > `Check quality ratchet` (own lane of `ci-final-gate`, run on every PR: the size
  rule has no path filter), running `pnpm exec conventions quality` against the CODEOWNED
  [`quality.config.json`](../../quality.config.json). Locally: commit, then `pnpm check:quality` (the command
  measures committed code; base = merge-base with `origin/develop`, override `QUALITY_BASE=<sha>`; the same
  command is `just ci-quality-ratchet`). The catalog rule uses the same wiring:
  `conventions catalog`, `pnpm check:catalog`, `just ci-catalog`.
- **Who owns the implementation:** the gate is the `quality` command of the exact-pinned
  `@radandevist/conventions` package (the script it replaced is gone, #2614), so the measurement, its tests and
  its fail-closed rules are maintained there. This repository owns the numbers in `quality.config.json` and one
  small contract test (`packages/scripts-ts/src/quality-gate-contract.test.ts`) that drives the real command on
  throwaway fixtures and fails if it stops rejecting a size/zone/function/catalog violation.
  **The measurement ships Linux x64 binaries only** (`@coderot-ai/cli` and its `jscpd`
  sidecar): it runs in Linux CI and on a Linux (or WSL) workstation; on macOS/Windows, CI is authoritative.
- **Function cap:** every added or modified function is at most `functionCap` (15). The command compares the
  touched functions of the measured tree against the cap directly — it does **not** re-measure the base tree,
  so a touched function already above the cap fails even when the PR lowered it. That is stricter than the
  retired script, which accepted any strict decrease (e.g. 19 → 16); it is a package-side gap, being fixed
  upstream by restoring the base-tree pairing, not a repo rule. Until then, bring the function under the cap
  or split it. Waivers are the `exceptions` entries (`path`, `name`, `reason`; `<anonymous>` is refused).
- **Baseline never rises:** the config is read at the PR's base SHA for zones and exclusions, so a PR cannot
  stop judging a zone it is measured against, and any raise of a value, a tolerance, the size cap or a new
  waiver fails unless the owner allowed it: the `quality-baseline-exception` label on the PR, or an
  `ownerApproved` entry added by the PR (`<zone>.<metric>=<value>`, `functionCap=…`, `prSizeMaxLines=…`,
  `tolerancePer1k=…`, or `exception:<path>::<name>`), reviewed through CODEOWNERS. Set the label, then edit the
  PR description so it is re-read. The merge queue has no labels: a raise lands there only through
  `ownerApproved`. `size-exception` does the same for a large PR; locally `QUALITY_SIZE_EXCEPTION=1` mimics it.
  Ratios are per 1000 SLOC: deleting simple code can raise a zone (owner exception).
- **Introducing the config:** on the PR that first adds `quality.config.json`, the base branch has none, so the
  command fails with `BASELINE introduced` until the owner applies `quality-baseline-exception` to that PR.
  `ownerApproved` cannot bootstrap it: that comparison needs a base config, and the label is the documented
  path (set it, then re-read the event as above).
- **Known limits:** a clone scan that is partial but still has valid clones cannot be detected (only an empty or
  an invalid one fails); deleting a code line right after a function flags it; a function moved within its file
  counts as modified; C# overloads share one waiver — a waiver for `Foo` in a file also silences a new above-cap
  `Foo` overload, so the PR shows no new `exceptions` entry and the baseline check sees no raise (package-side
  gap, being fixed upstream; keep `exceptions` empty until it is). The package's default test glob `**/*.test.*`
  also matches non-code files named `*.test.yml` (`apps/front/docker-compose.test.yml`,
  `apps/front/traefik-dynamic.test.yml`), so those lines are exempt from the PR size budget where the retired
  script counted them — a package-side gap, being fixed upstream; do not grow those files in a PR.
  **Quoted diff paths are a fail-open** (package-side gap, being fixed upstream): the adopted parser does not
  decode Git's quoted `+++ "b/café.ts"` headers nor strip the trailing tab Git adds to a path containing a space,
  and `checkFunctionCap` skips a file it has no touch range for, so a new above-cap function under such a path is
  not judged. The same quoting defeats the exact-suffix size exemptions (snapshots, lockfiles, `openapi.json`
  under a non-ASCII path) and the count can include those lines; an added line whose content starts with `++ `
  is read as a file header, dropping the later hunks of that file. Keep new code in ASCII paths without spaces
  until the package is fixed.
- **Tightening a palier:** a dedicated PR lowers values by hand from the figures `pnpm check:quality` prints on
  the base branch.
