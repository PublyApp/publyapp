# Releases

One version for the whole product, in the root `package.json` and `CHANGELOG.md`.
Internal packages keep their own version and never appear in a note; nothing is
published to npm. Changesets plus two workflows: no hand-edited changelog.

## Add a note

`pnpm changeset`: pick `publyapp`, then `minor` or `patch`, and write one plain
English sentence starting with `**New**`, `**Improved**` or `**Fixed**`.

Good: `**New** — A social account that needs reconnecting stays on the integrations screen, marked, instead of disappearing.`

Bad (internal work): `Refactor the reconnect banner and add a query invalidation.`

The **Changeset note** check fails when a shipped-code PR titles itself `feat`,
`fix`, `perf` or carries `!` and adds no `.changeset/*.md` note. Shipped code is
`apps/api`, `apps/front/src` and runtime packages such as `packages/shared-ts`;
tests, generated files, docs, CI and tooling need none. Exemptions: the
`no-changeset` label (users cannot notice the change) and the release PR
(`changeset-release/develop`). The merge queue passes: the PR run already judged
the note. **The owner must mark Changeset note required**; a workflow cannot.

## Version choice in 0.x

- `patch` — a user-facing fix.
- `minor` — a new capability, a visible improvement, or a breaking change; say so
  in the note.
- `major` — reserved for the move to 1.0.0.

The first release is `0.1.0`; `0.0.0` is a placeholder.

## Who does what at a deploy

1. **Author** adds the note in the feature PR and merges to `develop`.
2. **`release` workflow** versions the root package, writes `CHANGELOG.md` and opens
   one PR to `develop`, `chore: release PublyApp`. The workflow token opens it, so
   CI does not start: **the owner closes and reopens it** after each update.
3. **Owner** reviews the changelog, merges the release PR, then approves the
   `production` environment for **deploy production**.
4. **Deploy** writes the production branch; the **`release tag` workflow** proves
   the SHA and creates `vX.Y.Z` with the matching changelog section.
5. A rollback, a second deploy of the same version, or `0.0.0`: no tag, no release.

## Rules

- Never edit `CHANGELOG.md` or the root version by hand.
- Never publish with Changesets: no publish script; the deploy workflow tags.
