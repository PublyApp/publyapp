import { execFileSync } from 'node:child_process';
import process from 'node:process';

import { isDirectRun } from './is-direct-run.ts';

// #2604: every merge into develop fires a full `push` run on the exact commit
// the merge queue has just certified. That run checks nothing the queue did
// not already check — same workflow, same commit, and the queue runs MORE (the
// full API suite and the full e2e matrix, where the PR run narrows both) — and
// it starts at the busiest moment, filling the runner pool the next queue entry
// is waiting for.
//
// A develop push may therefore skip its heavy lanes when, and only when, a
// successful `merge_group` run of this workflow exists on that exact commit.
// Everything below fails closed: an unreadable or truncated run list, a run for
// another workflow or another base branch, or a run that did not succeed all
// mean "not certified", which makes the classifier run every lane.
//
// The certification is proven twice: the classifier resolves it before
// deciding (a failed lookup runs everything), and the aggregate gate re-reads
// it before accepting a green push run whose lanes were skipped.

/** The one workflow whose merge_group run may certify a develop push. */
export const CERTIFYING_WORKFLOW_PATH = '.github/workflows/ci.yml';

/**
 * Merge-queue refs are `gh-readonly-queue/{base_branch}/pr-{number}-{sha}`
 * (GitHub's `merge_group` event). Pinning the develop prefix keeps a green run
 * queued for another base branch from certifying a develop push.
 */
export const DEVELOP_QUEUE_REF_PREFIX = 'gh-readonly-queue/develop/';

/** The ref a develop push reports, as `github.ref`. */
export const DEVELOP_REF = 'refs/heads/develop';

/** One workflow run, narrowed to the fields this decision reads. */
export type WorkflowRun = {
	conclusion: string | null;
	event: string;
	head_branch: string;
	head_sha: string;
	id: number;
	path: string;
};

/**
 * Port: the runs GitHub lists for one commit, plus the total GitHub reports so
 * a truncated page can be detected instead of silently narrowing the search.
 * The runs are `unknown` on purpose — the decision validates them.
 */
export type WorkflowRunReader = (sha: string) => {
	runs: unknown[];
	total_count: number;
};

export type PushCertification =
	| { certified: true; reason: string; runId: number }
	| { certified: false; reason: string };

/** A verdict that reads as a sentence, for the CI log. */
export type PushSkipVerdict = { ok: boolean; reason: string };

const COMMIT_SHA = /^[0-9a-f]{40}$/;

/** Runs listed per request; a bigger reported total means the page is incomplete. */
const RUNS_PER_PAGE = 100;

const notCertified = (reason: string): PushCertification => ({
	certified: false,
	reason,
});

/**
 * True only for the push this workflow may ever skip: a push whose ref is
 * develop. Every other event or ref runs everything.
 */
export const isDevelopPush = (eventName: string, ref: string): boolean =>
	eventName === 'push' && ref === DEVELOP_REF;

const isWorkflowRun = (value: unknown): value is WorkflowRun => {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const run = value as Record<string, unknown>;

	return (
		typeof run.id === 'number' &&
		typeof run.head_sha === 'string' &&
		typeof run.head_branch === 'string' &&
		typeof run.path === 'string' &&
		typeof run.event === 'string' &&
		(run.conclusion === null || typeof run.conclusion === 'string')
	);
};

/**
 * Pure decision: does a successful merge_group run of this workflow exist on
 * this exact commit, on the develop merge queue?
 *
 * Fail-closed cases: a SHA that is not a full commit id, an unreadable run
 * list, a list shorter than GitHub's reported total (truncation), no matching
 * run at all, or matching runs that all ended unsuccessfully.
 */
export const certifyDevelopPush = ({
	sha,
	runs,
	totalCount,
	workflowPath = CERTIFYING_WORKFLOW_PATH,
}: {
	sha: string;
	runs: unknown;
	totalCount: unknown;
	workflowPath?: string;
}): PushCertification => {
	if (!COMMIT_SHA.test(sha)) {
		return notCertified(
			`"${sha}" is not a full commit SHA, so no run list can be trusted`,
		);
	}
	if (!Array.isArray(runs) || !runs.every(isWorkflowRun)) {
		return notCertified(
			`the workflow-run list for ${sha} is missing or malformed; failing closed`,
		);
	}
	if (totalCount !== runs.length) {
		return notCertified(
			`GitHub reports ${String(totalCount)} run(s) for ${sha} but returned ${runs.length}; the list is incomplete, so failing closed`,
		);
	}
	const onCommit = runs.filter(
		(run) =>
			run.head_sha === sha &&
			run.path === workflowPath &&
			run.event === 'merge_group' &&
			run.head_branch.startsWith(DEVELOP_QUEUE_REF_PREFIX),
	);
	if (onCommit.length === 0) {
		return notCertified(
			`no merge_group run of ${workflowPath} on the develop merge queue at ${sha}`,
		);
	}
	const succeeded = onCommit.filter((run) => run.conclusion === 'success');
	if (succeeded.length === 0) {
		const conclusions = onCommit
			.map((run) => run.conclusion ?? 'unfinished')
			.join(', ');
		return notCertified(
			`the merge_group run(s) of ${workflowPath} at ${sha} did not succeed (${conclusions})`,
		);
	}
	const [run] = succeeded;

	return {
		certified: true,
		runId: run.id,
		reason: `merge_group run ${run.id} of ${workflowPath} succeeded on ${sha} (queue ref ${run.head_branch})`,
	};
};

/**
 * Adapter: `gh api` over the repository's run list, filtered by commit. Looks
 * at every event so a push run on the same commit cannot be mistaken for the
 * merge-queue run that certified it. Throws on any failure; the callers turn
 * that into "not certified".
 */
export const createGhWorkflowRunsReader =
	(repository: string): WorkflowRunReader =>
	(sha: string) => {
		const output = execFileSync(
			'gh',
			[
				'api',
				`repos/${repository}/actions/runs?head_sha=${sha}&per_page=${RUNS_PER_PAGE}`,
				'--jq',
				'{total_count, workflow_runs: [.workflow_runs[] | {id, head_sha, head_branch, path, event, conclusion}]}',
			],
			{ encoding: 'utf8' },
		);
		const payload: unknown = JSON.parse(output);
		if (typeof payload !== 'object' || payload === null) {
			throw new Error('gh api returned a non-object workflow-run payload');
		}
		const { total_count: totalCount, workflow_runs: workflowRuns } =
			payload as Record<string, unknown>;
		if (typeof totalCount !== 'number' || !Array.isArray(workflowRuns)) {
			throw new Error(
				'gh api returned a workflow-run payload without total_count/workflow_runs',
			);
		}

		return { total_count: totalCount, runs: workflowRuns };
	};

/**
 * Resolves the certification for this run from the environment. Never throws:
 * a missing repository, a failed `gh` call, or an unexpected event/ref are all
 * "not certified", which runs every lane. The reader is a parameter so tests
 * can inject one without a network.
 */
export const certifyDevelopPushFromEnvironment = (
	env: Record<string, string | undefined> = process.env,
	readRuns: (
		repository: string,
	) => WorkflowRunReader = createGhWorkflowRunsReader,
): PushCertification => {
	const eventName = env.GITHUB_EVENT_NAME ?? '';
	const ref = env.GITHUB_REF ?? '';
	if (!isDevelopPush(eventName, ref)) {
		return notCertified(
			`event ${eventName || '(missing)'} on ${ref || '(missing ref)'} is not a develop push`,
		);
	}
	const repository = env.GH_REPO ?? '';
	if (repository === '') {
		return notCertified(
			'GH_REPO is not set, so the workflow-run list cannot be read',
		);
	}
	const sha = env.GITHUB_SHA ?? '';
	try {
		const { runs, total_count: totalCount } = readRuns(repository)(sha);

		return certifyDevelopPush({ sha, runs, totalCount });
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return notCertified(
			`reading the workflow runs for ${sha} failed: ${message}`,
		);
	}
};

/**
 * The gate's own proof that a push run may report green with its lanes
 * skipped. Fail closed: only a develop push whose classifier skipped EVERY
 * lane may pass, and only with a certification in hand. All-true is the
 * ordinary push (nothing skipped); a mixed set is never legitimate.
 */
export const verifyPushSkip = ({
	eventName,
	ref,
	classifierOutputs,
	certification,
}: {
	eventName: string;
	ref: string;
	classifierOutputs: Record<string, unknown>;
	certification?: PushCertification;
}): PushSkipVerdict => {
	if (eventName !== 'push') {
		return {
			ok: true,
			reason: `event ${eventName || '(missing)'} is not a push; nothing to certify`,
		};
	}
	const values = Object.values(classifierOutputs);
	if (
		values.length === 0 ||
		values.some((value) => value !== 'true' && value !== 'false')
	) {
		return {
			ok: false,
			reason:
				'classifier lane outputs are missing or not a literal true/false; failing closed',
		};
	}
	if (values.every((value) => value === 'true')) {
		return {
			ok: true,
			reason: 'every lane ran on this push; no certification is needed',
		};
	}
	if (!isDevelopPush(eventName, ref)) {
		return {
			ok: false,
			reason: `only a develop push may skip lanes, and this run is on ${ref || '(missing ref)'}`,
		};
	}
	if (!values.every((value) => value === 'false')) {
		return {
			ok: false,
			reason:
				'a push must either run every lane or skip every lane; a partial set is not legitimate',
		};
	}
	if (certification?.certified !== true) {
		return {
			ok: false,
			reason: `every lane was skipped without a green merge_group run of ${CERTIFYING_WORKFLOW_PATH} on this exact commit: ${
				certification?.reason ?? 'no certification was attempted'
			}`,
		};
	}

	return {
		ok: true,
		reason: `every lane was skipped: ${certification.reason}`,
	};
};

const readClassifierOutputs = (raw: string): Record<string, unknown> => {
	const parsed: unknown = JSON.parse(raw);
	if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
		throw new Error('CI_CLASSIFIER_OUTPUTS is not a JSON object');
	}

	return parsed as Record<string, unknown>;
};

/**
 * CLI for the aggregate gate: proves (or refuses) this push run's skipped
 * lanes before the artifacts are aggregated. Exits non-zero on any doubt, so
 * the gate stays fail-closed.
 */
const verify = () => {
	const eventName = process.env.GITHUB_EVENT_NAME ?? '';
	const ref = process.env.GITHUB_REF ?? '';
	let classifierOutputs: Record<string, unknown>;
	try {
		classifierOutputs = readClassifierOutputs(
			process.env.CI_CLASSIFIER_OUTPUTS ?? '{}',
		);
	} catch (error) {
		console.error(
			`push certification: cannot read CI_CLASSIFIER_OUTPUTS: ${
				error instanceof Error ? error.message : String(error)
			}`,
		);
		process.exit(1);
	}
	const everyLaneRan = Object.values(classifierOutputs).every(
		(value) => value === 'true',
	);
	const certification =
		eventName === 'push' && !everyLaneRan
			? certifyDevelopPushFromEnvironment()
			: undefined;
	const verdict = verifyPushSkip({
		eventName,
		ref,
		classifierOutputs,
		certification,
	});
	const line = `push certification: ${verdict.reason}`;
	if (verdict.ok) {
		console.log(line);
		return;
	}
	console.error(line);
	process.exit(1);
};

if (isDirectRun(import.meta.url)) {
	if (process.argv[2] !== '--verify') {
		console.error(
			'Usage: node packages/scripts-ts/src/ci-develop-push-certification.ts --verify',
		);
		process.exit(1);
	}
	verify();
}
