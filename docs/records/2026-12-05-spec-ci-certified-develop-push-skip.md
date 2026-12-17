# CI: a certified develop push skips the lanes the merge queue just ran

Date: 2026-12-05. Supersedes the "push runs every lane" rule in
[`2026-09-05-spec-ci-consolidation-design.md`](2026-09-05-spec-ci-consolidation-design.md); issue #2604.

Every push runs all six lanes, except a develop push whose exact SHA already has a successful
`merge_group` run of `.github/workflows/ci.yml` on `gh-readonly-queue/develop/`. The queue ran
the same workflow and more, so re-running the heavy lanes checks nothing new. The skip is
certified only when all hold: event `push`, ref `refs/heads/develop`, a full 40-hex SHA, a
complete run page, and a run with that `head_sha`, that workflow `path`, `event: merge_group`,
the develop queue prefix and `conclusion: success`. Anything else (missing `GH_REPO`, a failed
or malformed `gh api` call, another workflow or base, an unfinished run) runs every lane.

The final gate does not trust the classifier: its `Verify develop push certification` step
(`if: always()`, no `continue-on-error`) re-reads the six lane outputs and run list. All `true`,
or all `false` with a green queue run, passes; a partial set, a missing/extra lane, or a skipped
push under an unknown event or non-develop ref fails.

## Bespoke-guard admission

[`test-conventions.md`](../guides/test-conventions.md#bespoke-guard-admission-hard-rule)
governs this new executable policy assertion; all six conditions are proved:

1. **Current failure.** The classifier's skip is the only proof the pushed SHA was certified, so
   a defect leaves the gate green with every heavy lane skipped. The red command reproduces it;
   deleting the step from a copy of `ci.yml` leaves `check-ci-gate-structure.ts` at exit 0.
2. **Critical invariant.** The gate never reports green for a push whose heavy lanes were skipped without a successful `merge_group` run on the exact commit.
3. **No simpler coverage.** Unit tests prove the decision, not that the live step reads the lane outputs and run list; the aggregate gate has no certification input.
4. **Smallest mechanism.** One step in the existing gate job and one module reused by the
   classifier and the gate (`certifyDevelopPush`, reusing `execFileGhApi`); no new job or adapter.
5. **Red/green proof** (2026-12-05, `<sha>` = `18ddc2c2d4b134c8e1e60a1e296fc7580094f486`):
   RED: replace `certifyDevelopPushFromEnvironment()` with `{certified: true, ...}` in
   `ci-changed-paths.ts`; the `--lanes` run exits 0 and writes all six lanes `false`. GREEN: the
   unmutated gate refuses that set with `GH_REPO` empty, exit 1 naming the missing certification;
   a fake `gh` returning the merge-group run exits 0, and the restored all-true run exits 0.
6. **Retirement.** Delete the step and module when GitHub offers a native rule that prevents a push run for a SHA already green in the merge queue.

## Evidence

The push SHA is the certified `merge_group` head SHA (`GITHUB_SHA`); four sampled merges
(`47520575217`, `47520230583`, `47520133717`, `47509868325`) each had a push run on the identical
commit. Measured: a successful develop push (`47511065801`) used 28 jobs and 3,319 job-seconds;
an all-lanes-false run (`46571267054`) used the same 28 jobs and 630 job-seconds.
