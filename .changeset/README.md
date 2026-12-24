# Changesets

One version for the whole product: `publyapp` is the only package a note names;
internal packages keep their version. Nothing goes to npm.

Add one note per change with `pnpm changeset`: pick `publyapp`, choose `minor` or
`patch`, and write one plain English sentence starting with `**New**`, `**Improved**`
or `**Fixed**`. The release PR gathers the notes into `packages/publyapp/CHANGELOG.md`.
Full guide: [`docs/guides/releases.md`](../docs/guides/releases.md).
