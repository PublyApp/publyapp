# Releases
One version for the whole product, in `packages/publyapp/package.json` and its
`CHANGELOG.md`; nothing goes to npm and nobody edits either by hand.

## Add a note
`pnpm changeset`: pick `publyapp`, then `minor` or `patch`. One plain English
sentence per change, starting with `**New**`, `**Improved**` or `**Fixed**`.

The **Changeset note** check fails when a shipped-code PR titles itself `feat`,
`fix`, `perf` or carries `!` without a `.changeset/*.md` note naming `publyapp`.
Every note a PR adds or edits must be valid whatever its title: one line of front
matter, `'publyapp': patch`, `minor` or `major`, then a summary. Shipped code is
`apps/api`, `apps/front/src`, `apps/front/server.ts`, `apps/front/public/` and
runtime packages such as `packages/shared-ts`; tests, generated files, docs, CI
and tooling need none. Exempt: the `no-changeset` label, the release PR from
`changeset-release/develop` here, and the merge queue.

## Versions in 0.x
`patch` is a user-facing fix, `minor` a new capability or breaking change (say
so), `major` the move to 1.0.0. The first release is `0.1.0`; `0.0.0` is a
placeholder.

## Who does what
1. **Author** adds the note in the feature PR and merges to `develop`.
2. **`release` workflow** versions `packages/publyapp`, writes its `CHANGELOG.md`,
   and opens or updates the one PR to `develop`, `chore: release PublyApp`.
3. **Owner** reviews the changelog, approves its waiting runs, merges, then
   approves **deploy production**.
4. **`release tag`** proves the deployed SHA, creates `vX.Y.Z`, then publishes
   `--verify-tag` with every section above the highest tag. A rerun completes a
   missing release; a rollback or a second deploy creates nothing.
5. A successful deploy means the production branch was pushed: Dokploy migrates
   and starts afterwards, so a failed start still gets its tag.
