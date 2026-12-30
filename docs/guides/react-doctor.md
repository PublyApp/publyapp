# React Doctor -- HARD Rule

> **Status: HARD / AUTHORITATIVE.** Binding on all contributors (human and AI). A pull request may not
> leave any React Doctor finding in a file it changes. Deviations require an explicit,
> reviewer-approved justification in the PR (see [Suppressing a finding](#suppressing-a-finding-legitimately)).
> Enforced automatically by the `React Doctor` CI check.

[React Doctor](https://www.react.doctor) is a static analyzer for React health -- security,
correctness, performance, accessibility, and architecture. A one-off "score bump" every few months does
not keep a codebase healthy: the debt simply grows back between sweeps. This rule shifts the work
**left**, onto each change, so health is maintained continuously instead of being periodically rescued.

---

## The rule, in one line

**Before you open a PR, run React Doctor on your changes and fix every finding in the files you touched --
all findings in a touched file, not just the ones on lines you edited. A PR that leaves any finding in a
file it changes does not pass -- the CI gate fails and review blocks it.**

You are responsible for every file **you** touch, including pre-existing debt already in it: touching a
file means leaving it clean. Files you did not change are out of scope -- the gate is scoped to your
changed files, not the whole repo.

---

## What the gate checks

The `React Doctor` GitHub Actions check runs on every PR to `develop`:

```bash
node packages/scripts-ts/src/react-doctor-gate.ts --scope files --base origin/<base-branch> --blocking warning
```

`just react-doctor` runs the same command (the wrapper always scans from the repository root). The wrapper runs `pnpm dlx react-doctor@0.9.23`
(the pin lives in `react-doctor-gate.ts`) and also **fails an incomplete scan** (a skipped check, a skipped
project, or no readable report): React Doctor alone exits 0 in those cases.

- **`--scope files`** -- every file your PR changes is evaluated **in full** -- all findings in it, not just
  those on the lines you edited (but not files you didn't touch, and not the whole repo).
- **`--blocking warning`** -- **both** error- and warning-severity findings fail the check. React Doctor's
  default (`--blocking error`) would let warnings through; we do not -- most findings here are warnings.
- Every changed file clean exits `0`; any finding in a changed file exits non-zero and **fails the check**.

The version is **pinned** (`0.9.23`) so the gate is deterministic -- a new React Doctor release cannot
silently start failing open PRs. Bumping it is a deliberate PR (see [Updating React Doctor](#updating-react-doctor)).

---

## How to check your changes locally (do this before pushing)

```bash
# Every file you changed vs the base branch, evaluated in full -- the same wrapper and arguments CI runs
# (it scans from the repository root, so front and mobile are both covered).
just react-doctor

# Narrower views: only findings on the exact lines you edited, or only findings your change newly introduced.
cd apps/front && pnpm dlx react-doctor@0.9.23 --scope lines --verbose
cd apps/front && pnpm dlx react-doctor@0.9.23 --scope changed --verbose

# Whole-repo health + the 0-100 score (a whole-repo aggregate that drifts with the code and the pinned tool version).
cd apps/front && pnpm dlx react-doctor@0.9.23 --verbose
cd apps/front && pnpm dlx react-doctor@0.9.23 --score
```

`--verbose` prints the file, line, rule, and a help link per finding.
To understand a specific finding: `cd apps/front && pnpm dlx react-doctor@0.9.23 why <file>:<line>`.

---

## Fixing a finding

1. Read the rule's canonical recipe -- the `help` URL in the report, or
   `https://www.react.doctor/prompts/rules/<plugin>/<rule>.md`.
2. Apply the smallest behavior-preserving fix that follows this repo's conventions (AGENTS.md): French
   user-facing values / English identifiers, arrow-function style, **reuse before build**, and **never**
   weaken audit logging.
3. Re-run the local command above and confirm the finding is gone.
4. Keep correctness first. If the canonical fix would change behavior, breaks a test, or fights another
   HARD rule, do **not** force it -- prefer a different safe fix, or suppress with justification (below).

---

## Suppressing a finding legitimately

Some findings are false positives or a poor fit for this codebase. Suppression is allowed but is
**reviewable** -- a silent suppression to dodge the gate is itself a HARD violation. Narrowest tool first:

- **One occurrence is a genuine FP** -> inline-disable on that line, with a comment saying *why*, and call
  it out in the PR description.
- **A rule consistently mis-fires here** -> set it in `apps/front/doctor.config.json` (or
  `apps/mobile/doctor.config.json`) in a dedicated, justified PR -- not bundled into a feature change. Reasons
  for the current entries are in [Rules the 0.9.23 bump changed](#rules-the-0923-bump-changed).

Never disable a rule, raise `--blocking`, or pin a different version solely to make your own PR pass.

---

## Updating React Doctor

Bumping the pinned version is a deliberate, isolated PR: change the pinned version in
`packages/scripts-ts/src/react-doctor-gate.ts` **and** in this guide, run a full
`pnpm dlx react-doctor@<new> --verbose` in `apps/front` and `apps/mobile`, compare `rules list` of both
versions (a rule that is on today and off by default in the new one must be set back on in the config), and fix (or, with justification, suppress)
anything the new version surfaces in that same PR. This keeps the version bump and its fallout
reviewable together, and keeps the gate deterministic between bumps.

---

## Rules the 0.9.23 bump changed

0.9.23 turns off by default 46 rules that were on in 0.9.12. Both `doctor.config.json` files set them back to
`warn` (front: the 38 non-React-Native ones; mobile: all 46), so the bump removes no protection. Among them
`no-multi-component-file` (restored on purpose in #1291), `no-children-prop`,
`no-impure-call-at-module-scope`, `js-combine-iterations`, `prefer-useReducer`, the `rn-*` rules.

Left off, with who covers it:

- `no-high-complexity-react-function` (new in 0.9.23, cyclomatic > 15; 0.9.12 had no such rule): off.
  `check:quality` (cognitive cap 15 plus baselines) is the one ruler for complexity; the two disagreed.
- `unused-export` / `unused-file` (opt-in since 0.9.23): knip (`just knip`, CI knip step) covers them.

Path exceptions (`ignore.overrides`), because the 0.9.23 scan now reads `apps/front/scripts`:

- `scripts/**`: `async-await-in-loop` (the guards await in order on purpose), `js-set-map-lookups`,
  `js-combine-iterations`, `no-impure-call-at-module-scope` -- dev tooling, not shipped React.
- `scripts/ci/check-front-runtime-image.ts`: `no-fetch-response-used-without-status-check` -- the status is
  returned and any HTTP status is a pass for that liveness probe.
- `src/components/field/field-checkbox-group.tsx`: `js-set-map-lookups` -- tiny option lists; the render
  function is over the complexity cap, so touching it needs its own refactor.

A full scan of `apps/front` and `apps/mobile` is green with this config.

---

## Related

- Frontend coding standards: [`AGENTS.md`](../../AGENTS.md)
- CI gate guide: [`local-ci-gate.md`](./local-ci-gate.md)
- Lint rules: [`lint-rules.md`](./lint-rules.md)
