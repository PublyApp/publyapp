# CI: a certified develop push skips the lanes the merge queue just ran

Date: 2026-12-05. Supersedes, without editing, the "push runs every lane" rule in
[`2026-09-05-spec-ci-consolidation-design.md`](2026-09-05-spec-ci-consolidation-design.md)
at line 200 ("push and merge-group events run every lane by construction") and line 206
(fail-closed rule 3, "A `push` event sets every lane to `true`"). Issue: #2604.

## Superseded rule

The 2026-09-05 record made every `push` classify all six lanes `true`. That remains true for
every push except one: a push to `develop` whose exact SHA already has a successful
`merge_group` run of `.github/workflows/ci.yml` on the develop merge queue. The merge queue
runs the same workflow on the same commit, and runs more (the full API suite and the full E2E
matrix), so re-running the heavy lanes on the post-merge push checks nothing new and starts at
the busiest moment for the runner pool. The `merge_group` rule (line 205) is unchanged.

## Rule

A develop push may skip all six heavy lanes only when all of the following hold; anything else
runs every lane:

- the event is `push` and `github.ref` is exactly `refs/heads/develop`;
- the pushed SHA is a full 40-hex commit id;
- GitHub's run list for that SHA is complete (`total_count` equals the returned page length);
- a run exists with `head_sha` equal to that SHA, `path` equal to `.github/workflows/ci.yml`,
  `event` equal to `merge_group`, `head_branch` under `gh-readonly-queue/develop/`, and
  `conclusion` equal to `success`.

The classifier reads this certification before it reads any changed-path evidence. A missing
`GH_REPO`, a failed or malformed `gh api` response, a truncated page, a run for another
workflow or base branch, or an unfinished/failed queue run is `certified: false`, which runs
every lane.

The run list is decoded at the I/O boundary (`parseWorkflowRunsPage`) into typed runs; the
decision never accepts an unvalidated entry, so a malformed one cannot be skipped over and
leave a plausible partial list.

## The gate still proves the skip

The final gate does not trust the classifier. Its `Verify develop push certification` step
(`if: always()`, no `continue-on-error`) re-reads the same six lane outputs and the same run
list. A push must report either all six lanes `true`, or all six `false` **with** a green
`merge_group` run on the exact commit; a partial set, a missing/extra lane key, a non-literal
value, or a non-develop ref fails the gate. The six-lane JSON lives once at the gate job level
so the aggregate step and the certification step cannot inspect different lane sets.

Skipping is per lane, not per job: every job still runs, uploads its `ci-lane-result`, and the
aggregate contract is unchanged. The e2e lanes already report `not_applicable` on `push` for
the same reason.

## Evidence

The push SHA is the certified `merge_group` head SHA: GitHub reports the merge-group SHA as
`GITHUB_SHA`, and four sampled merges (`47520575217`, `47520230583`, `47520133717`,
`47509868325`) each had a push run on the identical commit. The skip fires only for an
`?head_sha=<sha>` result, so a run on another commit can never certify it.

Measured shape: a successful develop push run (`47511065801`) used 28 jobs and 3,319
job-seconds; an all-lanes-false run of the same workflow (`46571267054`, docs-only PR) used the
same 28 jobs and 630 job-seconds. The saving is in the sentinel-only lane jobs, not in the job
graph.
