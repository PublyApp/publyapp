# Changesets

One version for the whole product: `publyapp` is the only package a note names;
internal packages keep their version and appear in no note. Nothing goes to npm.

Add a note with `pnpm changeset`, pick `publyapp`, choose `minor` or `patch`, and
write one plain English sentence starting with `**New**`, `**Improved**` or
`**Fixed**`. The release PR gathers the notes into `CHANGELOG.md` and raises the
root version.

Full guide: [`docs/guides/releases.md`](../docs/guides/releases.md).
