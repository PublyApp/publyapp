import process from 'node:process';

import { execFileGhApi, ghJson } from './ci-gh-api.ts';
import type { GhApiRunner } from './ci-gh-api.ts';
import { LANE_OUTPUTS } from './ci-lane-outputs.ts';
import { isDirectRun } from './is-direct-run.ts';
import { isRecord } from './json-value.ts';
import type { JsonObject, JsonValue } from './json-value.ts';

// #2604: a develop push skips its heavy lanes only when the queue already ran
// this exact commit green. Fails closed; the gate proves the skip again.

/** The one workflow whose merge_group run may certify a develop push. */
export const CERTIFYING_WORKFLOW_PATH = '.github/workflows/ci.yml';

/** Merge-queue refs are `gh-readonly-queue/{base_branch}/pr-{number}-{sha}`. */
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
	run_attempt: number;
	/** Base branches of the pull requests the run belongs to (empty for non-PR runs). */
	pull_request_base_refs: readonly string[];
};

/** One page of the run list; `total_count` detects a truncated page. */
export type WorkflowRunPage = {
	runs: readonly WorkflowRun[];
	total_count: number;
};

/** Port: the runs GitHub lists for one commit, already parsed. */
export type WorkflowRunReader = (sha: string) => WorkflowRunPage;

export type PushCertification =
	| { certified: true; reason: string; runId: number }
	| { certified: false; reason: string };

/** A verdict that reads as a sentence, for the CI log. */
export type PushSkipVerdict = { ok: boolean; reason: string };

/** A full 40-hex commit SHA. */
export const COMMIT_SHA = /^[0-9a-f]{40}$/;

/** Runs listed per request; a bigger reported total means the page is incomplete. */
const RUNS_PER_PAGE = 100;

const notCertified = (reason: string): PushCertification => ({
	certified: false,
	reason,
});

/** True only for a develop push; every other event or ref runs everything. */
export const isDevelopPush = (eventName: string, ref: string): boolean =>
	eventName === 'push' && ref === DEVELOP_REF;

const isStringArray = (value: JsonValue): value is string[] =>
	Array.isArray(value) && value.every((item) => typeof item === 'string');

/** Decodes one listed run; throws on any missing field, never skips it. */
export const parseWorkflowRun = (value: JsonValue): WorkflowRun => {
	if (!isRecord(value)) {
		throw new Error('a workflow-run entry is not a JSON object');
	}
	const { conclusion, event, head_branch, head_sha, id, path, run_attempt } =
		value;
	if (
		typeof id !== 'number' ||
		typeof head_sha !== 'string' ||
		typeof head_branch !== 'string' ||
		typeof path !== 'string' ||
		typeof event !== 'string' ||
		typeof run_attempt !== 'number' ||
		(conclusion !== null && typeof conclusion !== 'string')
	) {
		throw new Error('a workflow-run entry is malformed');
	}

	const bases = value.pull_request_base_refs;
	if (bases !== undefined && !isStringArray(bases)) {
		throw new Error('a workflow-run entry is malformed');
	}

	return {
		conclusion,
		event,
		head_branch,
		head_sha,
		id,
		path,
		run_attempt,
		pull_request_base_refs: bases ?? [],
	};
};

/** Decodes the `{total_count, workflow_runs}` payload `gh api` returns. */
export const parseWorkflowRunsPage = (payload: JsonValue): WorkflowRunPage => {
	if (!isRecord(payload)) {
		throw new Error('gh api returned a non-object workflow-run payload');
	}
	const { total_count: totalCount, workflow_runs: workflowRuns } = payload;
	if (typeof totalCount !== 'number' || !Array.isArray(workflowRuns)) {
		throw new Error(
			'gh api returned a workflow-run payload without total_count/workflow_runs',
		);
	}

	return {
		total_count: totalCount,
		runs: workflowRuns.map((run) => parseWorkflowRun(run)),
	};
};

/** Pure decision: a successful merge_group run on this exact commit? */
export const certifyDevelopPush = ({
	sha,
	runs,
	totalCount,
}: {
	sha: string;
	runs: readonly WorkflowRun[];
	totalCount: number;
}): PushCertification => {
	if (!COMMIT_SHA.test(sha)) {
		return notCertified(
			`"${sha}" is not a full commit SHA, so no run list can be trusted`,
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
			run.path === CERTIFYING_WORKFLOW_PATH &&
			run.event === 'merge_group' &&
			run.head_branch.startsWith(DEVELOP_QUEUE_REF_PREFIX),
	);
	if (onCommit.length === 0) {
		return notCertified(
			`no merge_group run of ${CERTIFYING_WORKFLOW_PATH} on the develop merge queue at ${sha}`,
		);
	}
	const succeeded = onCommit.filter((run) => run.conclusion === 'success');
	if (succeeded.length === 0) {
		const conclusions = onCommit
			.map((run) => run.conclusion ?? 'unfinished')
			.join(', ');
		return notCertified(
			`the merge_group run(s) of ${CERTIFYING_WORKFLOW_PATH} at ${sha} did not succeed (${conclusions})`,
		);
	}
	const [run] = succeeded;

	return {
		certified: true,
		runId: run.id,
		reason: `merge_group run ${run.id} of ${CERTIFYING_WORKFLOW_PATH} succeeded on ${sha} (queue ref ${run.head_branch})`,
	};
};

/**
 * Adapter: the shared `gh api` runner over this commit's run list. Throws on a
 * nonzero exit or a malformed payload; callers turn that into "not certified".
 */
export const createGhWorkflowRunsReader =
	(repository: string, run: GhApiRunner = execFileGhApi): WorkflowRunReader =>
	(sha: string) => {
		const payload = ghJson<JsonValue>(
			[
				`repos/${repository}/actions/runs?head_sha=${sha}&per_page=${RUNS_PER_PAGE}`,
				'--jq',
				'{total_count, workflow_runs: [.workflow_runs[] | {id, head_sha, head_branch, path, event, conclusion, run_attempt, pull_request_base_refs: [.pull_requests[]?.base.ref]}]}',
			],
			undefined,
			run,
		);

		return parseWorkflowRunsPage(payload);
	};

/**
 * Never throws: a missing repository, a failed `gh` call, or an unexpected
 * event/ref all mean "not certified", which runs every lane.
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
 * The gate's proof: only a develop push that skipped EVERY lane, with a
 * certification in hand, may pass. All-true is ordinary; mixed is illegal.
 */
export const verifyPushSkip = ({
	eventName,
	ref,
	classifierOutputs,
	certification,
}: {
	eventName: string;
	ref: string;
	classifierOutputs: JsonObject;
	certification?: PushCertification;
}): PushSkipVerdict => {
	const fail = (reason: string): PushSkipVerdict => ({ ok: false, reason });
	const pass = (reason: string): PushSkipVerdict => ({ ok: true, reason });

	if (eventName === 'pull_request' || eventName === 'merge_group') {
		return pass(`event ${eventName} is not a push; nothing to certify`);
	}
	// Only the exact six-lane contract may read as "all ran" or "all skipped".
	const laneKeys = Object.keys(classifierOutputs).sort();
	const expectedLaneKeys = [...LANE_OUTPUTS].sort();
	if (
		laneKeys.length !== expectedLaneKeys.length ||
		laneKeys.some((key, index) => key !== expectedLaneKeys[index])
	) {
		return fail(
			`classifier lane outputs must be exactly the six lanes (${LANE_OUTPUTS.join(', ')}), got ${
				laneKeys.join(', ') || '(none)'
			}; failing closed`,
		);
	}
	const values = LANE_OUTPUTS.map((lane) => classifierOutputs[lane]);
	if (values.some((value) => value !== 'true' && value !== 'false')) {
		return fail(
			'classifier lane outputs are not a literal true/false; failing closed',
		);
	}
	if (values.every((value) => value === 'true')) {
		return pass('every lane ran; no certification is needed');
	}
	// Missing/unknown event with skipped lanes is the bypass this step stops.
	if (eventName !== 'push') {
		return fail(
			`event ${eventName || '(missing)'} is not a push, pull_request or merge_group, yet lanes were skipped; failing closed`,
		);
	}
	if (!isDevelopPush(eventName, ref)) {
		return fail(
			`only a develop push may skip lanes, and this run is on ${ref || '(missing ref)'}`,
		);
	}
	if (!values.every((value) => value === 'false')) {
		return fail(
			'a push must either run every lane or skip every lane; a partial set is not legitimate',
		);
	}
	if (certification?.certified !== true) {
		return fail(
			`every lane was skipped without a green merge_group run of ${CERTIFYING_WORKFLOW_PATH} on this exact commit: ${
				certification?.reason ?? 'no certification was attempted'
			}`,
		);
	}

	return pass(`every lane was skipped: ${certification.reason}`);
};

const readClassifierOutputs = (raw: string): JsonObject => {
	const parsed: JsonValue = JSON.parse(raw);
	if (!isRecord(parsed)) {
		throw new Error('CI_CLASSIFIER_OUTPUTS is not a JSON object');
	}

	return parsed;
};

/** CLI: proves (or refuses) this push's skipped lanes before aggregation. */
const verify = () => {
	const eventName = process.env.GITHUB_EVENT_NAME ?? '';
	const ref = process.env.GITHUB_REF ?? '';
	let classifierOutputs: JsonObject;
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
	const everyLaneRan = LANE_OUTPUTS.every(
		(lane) => classifierOutputs[lane] === 'true',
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
