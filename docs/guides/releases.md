# Releases
One version for the whole product, in `packages/publyapp/package.json` and its
`CHANGELOG.md`; nothing goes to npm, and nobody edits either by hand.

## Add a note
`pnpm changeset`: pick `publyapp`, then `minor` or `patch`. One note per change,
one plain English sentence starting with `**New**`, `**Improved**` or `**Fixed**`.
Good: `**New** — Schedule a post for later and see it on the calendar.`
Bad (internal work): `Refactor the reconnect banner and add a query invalidation.`

The **Changeset note** check fails when a shipped-code PR titles itself `feat`,
`fix`, `perf` or carries `!` and adds no `.changeset/*.md` note naming `publyapp`.
Shipped code is `apps/api`, `apps/front/src`, `apps/front/server.ts`,
`apps/front/public/` and runtime packages such as `packages/shared-ts`; tests,
generated files, docs, CI and tooling need none.
Exemptions: the `no-changeset` label, the release PR from
`changeset-release/develop` in this repository, and the merge queue. After this
PR merges, the owner marks **Changeset note** required in the `develop` ruleset.

## Versions in 0.x
- `patch` — a user-facing fix.
- `minor` — a new capability, a visible improvement, or a breaking change; say so.
- `major` — the move to 1.0.0.
The first release is `0.1.0`; `0.0.0` is a placeholder.

## Who does what
1. **Author** adds the note in the feature PR and merges to `develop`.
2. **Owner**, **before the merge that lands this workflow**: Settings > Actions > General,
   turn on « Allow GitHub Actions to create and approve pull requests ». Until it
   is on, `release` cannot open the PR and fails on every push while notes pend.
3. **`release` workflow** versions `packages/publyapp`, writes its `CHANGELOG.md`
   and opens or updates the one PR to `develop`, `chore: release PublyApp`.
4. **Owner** reviews the changelog, approves its waiting runs with the merge box's
   **Approve workflows to run** button, merges, then approves **deploy production**.
5. **`release tag`** proves the deployed SHA, creates `vX.Y.Z`, then publishes
   `--verify-tag` with every section above the highest tag. A rollback or a second
   deploy of the same version creates nothing.
6. A successful deploy only means the production branch was pushed; Dokploy
   migrates and starts afterwards, so a failed start still gets its tag.
