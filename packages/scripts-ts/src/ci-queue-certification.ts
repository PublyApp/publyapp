import { createHash } from 'node:crypto';

import {
	CERTIFYING_WORKFLOW_PATH,
	COMMIT_SHA,
	DEVELOP_QUEUE_REF_PREFIX,
} from './ci-develop-push-certification.ts';
import type {
	PushSkipVerdict,
	WorkflowRun,
	WorkflowRunReader,
} from './ci-develop-push-certification.ts';
import { LANE_OUTPUTS } from './ci-lane-outputs.ts';
import type { LaneOutput } from './ci-lane-outputs.ts';
import { isRecord } from './json-value.ts';
import type { JsonObject, JsonValue } from './json-value.ts';

// #2710 step 3: a merge-queue run skips the lanes a pull-request run of the
// same workflow already proved green on the IDENTICAL git tree. Pattern:
// Strategy (the audited per-lane policy) behind a ports-and-adapters boundary
// (revision and proof lookups are ports; `git` and `gh` are the adapters)
// around one pure decision. It extends the develop-push certification (#2604):
// same run list, completeness check and workflow-path trust. Any doubt, error
// or ambiguity certifies nothing, which runs every lane.

/** Format tag of the proof a pull-request run publishes; bump on any change. */
export const QUEUE_PROOF_SCHEMA = 'ci-queue-proof/2';

/** Artifact name prefix; the full name is `<prefix><runId>-<runAttempt>`. */
export const QUEUE_PROOF_ARTIFACT_PREFIX = 'ci-queue-proof-';

/**
 * AUDITED lane policy: a lane is certifiable only when its pull-request run
 * executes exactly what the queue run executes, on inputs fully described by
 * the git tree (no ignore lists: every lane is a whole-tree input, because
 * e.g. front's env.test.ts runs `git ls-files` over the whole repository).
 * Re-audit a lane (read its jobs and every script they call for
 * `GITHUB_EVENT_NAME`, base-ref and clock reads) before flipping it.
 */
export const LANE_POLICY: Record<
	LaneOutput,
	{ certifiable: boolean; why: string }
> = {
	quality: {
		certifiable: false,
		why: 'its jobs include the dependency audits, which read advisory data that changes over time',
	},
	api: {
		certifiable: false,
		why: 'on a pull request the shards run only the modules the diff touches (api-test-selection.ts); only the queue runs the full suite',
	},
	e2e: {
		certifiable: false,
		why: 'the full suite runs only in the queue; a pull request runs a 12-spec smoke lane',
	},
	front: {
		certifiable: true,
		why: 'build, guards, typecheck and the 4 vitest shards run the same commands on both events (test:preuves picks its diff base by event, but declares the same proofs for an identical tree)',
	},
	docs: {
		certifiable: true,
		why: 'the docs checks run the same commands on both events',
	},
	react: {
		certifiable: true,
		why: 'React Doctor scans the files changed since the base; with an identical tree the queue scope is a subset of the pull-request scope (known blind spot: a develop that moved a file the pull request restored)',
	},
};

/** Lanes the queue always runs. */
export const ALWAYS_RUN_LANES: readonly LaneOutput[] = LANE_OUTPUTS.filter(
	(lane) => !LANE_POLICY[lane].certifiable,
);

/** A proof older than this is ignored. */
export const MAX_PROOF_AGE_MS = 24 * 60 * 60 * 1000;

/** Newest successful pull-request runs inspected per queue entry. */
export const MAX_PROOF_RUNS = 5;

/** One path of a git tree, as `git ls-tree -r` lists it. */
export type TreeEntry = {
	mode: string;
	type: string;
	object: string;
	path: string;
};

/** Port: what the lookup reads from git for one revision. Throws on failure. */
export type RevisionReader = {
	/** The git tree SHA of the commit. */
	treeSha: (rev: string) => string;
	/** The entries under the CI machinery paths. */
	machineryEntries: (rev: string) => readonly TreeEntry[];
};

/**
 * The CI machinery: a queue commit that edits it relative to its base can
 * never use a proof, because the proof writer is part of it. The queue's own
 * (reviewed) code does the check, so this narrows, not replaces, review.
 */
export const MACHINERY_PATHS: readonly string[] = [
	'.github',
	'packages/scripts-ts',
	'justfile',
];

/** Hash of the machinery entries; NUL-separated, so a path cannot forge one. */
export const machineryFingerprint = (entries: readonly TreeEntry[]): string => {
	if (entries.length === 0) {
		throw new Error('the CI machinery tree is empty');
	}
	const hash = createHash('sha256');
	for (const { mode, object, path } of [...entries].sort((a, b) =>
		a.path < b.path ? -1 : 1,
	)) {
		hash.update(`${mode}\0${object}\0${path}\0`);
	}

	return hash.digest('hex');
};

const HEX_64 = /^[0-9a-f]{64}$/;

/** What a green pull-request gate publishes about the tree it tested. */
export type QueueProof = {
	schema: typeof QUEUE_PROOF_SCHEMA;
	workflowPath: string;
	event: 'pull_request';
	runId: number;
	runAttempt: number;
	provenAt: string;
	treeSha: string;
	machinery: string;
	lanes: LaneOutput[];
};

/** Builds the proof. Only lanes that ran (classifier `true`) are proven. */
export const buildQueueProof = ({
	machineryEntries,
	treeSha,
	classifierOutputs,
	runId,
	runAttempt,
	now,
}: {
	machineryEntries: readonly TreeEntry[];
	treeSha: string;
	classifierOutputs: JsonObject;
	runId: number;
	runAttempt: number;
	now: Date;
}): QueueProof => ({
	schema: QUEUE_PROOF_SCHEMA,
	workflowPath: CERTIFYING_WORKFLOW_PATH,
	event: 'pull_request',
	runId,
	runAttempt,
	provenAt: now.toISOString(),
	treeSha,
	machinery: machineryFingerprint(machineryEntries),
	lanes: LANE_OUTPUTS.filter(
		(lane) =>
			classifierOutputs[lane] === 'true' && LANE_POLICY[lane].certifiable,
	),
});

const parseLanes = (value: JsonValue | undefined): LaneOutput[] => {
	const lanes = LANE_OUTPUTS.filter(
		(lane) => Array.isArray(value) && value.includes(lane),
	);
	if (!Array.isArray(value) || lanes.length !== value.length) {
		throw new Error('queue proof lanes is not a list of distinct known lanes');
	}

	return lanes;
};

/** Strict decode of a downloaded proof; throws on any deviation. */
export const parseQueueProof = (value: JsonValue): QueueProof => {
	if (!isRecord(value) || value.schema !== QUEUE_PROOF_SCHEMA) {
		throw new Error(`queue proof is not a ${QUEUE_PROOF_SCHEMA} object`);
	}
	const { runId, runAttempt, provenAt, treeSha, machinery } = value;
	if (
		value.workflowPath !== CERTIFYING_WORKFLOW_PATH ||
		value.event !== 'pull_request' ||
		typeof runId !== 'number' ||
		typeof runAttempt !== 'number' ||
		typeof provenAt !== 'string' ||
		Number.isNaN(Date.parse(provenAt)) ||
		typeof treeSha !== 'string' ||
		!COMMIT_SHA.test(treeSha) ||
		typeof machinery !== 'string' ||
		!HEX_64.test(machinery)
	) {
		throw new Error('queue proof header is malformed');
	}

	return {
		schema: QUEUE_PROOF_SCHEMA,
		workflowPath: CERTIFYING_WORKFLOW_PATH,
		event: 'pull_request',
		runId,
		runAttempt,
		provenAt,
		treeSha,
		machinery,
		lanes: parseLanes(value.lanes),
	};
};

/** Lanes the queue run may skip, and why, for the CI log. */
export type QueueCertification = {
	certifiedLanes: readonly LaneOutput[];
	reason: string;
};

const none = (reason: string): QueueCertification => ({
	certifiedLanes: [],
	reason,
});

/**
 * Pure decision. A lane is certified when a fresh proof for the SAME git tree
 * lists it, the lane is certifiable, and the CI machinery of the queue commit
 * equals its base's (and the proof's).
 */
export const certifyQueueLanes = ({
	mergeTreeSha,
	mergeMachinery,
	baseMachinery,
	proofs,
	now,
}: {
	mergeTreeSha: string;
	mergeMachinery: readonly TreeEntry[];
	baseMachinery: readonly TreeEntry[];
	proofs: readonly QueueProof[];
	now: Date;
}): QueueCertification => {
	const machinery = machineryFingerprint(mergeMachinery);
	if (machinery !== machineryFingerprint(baseMachinery)) {
		return none(
			'the queue commit changes the CI machinery (.github/, packages/scripts-ts/, justfile) relative to its base, so a pull-request proof cannot be trusted',
		);
	}
	const matching = proofs.filter(
		(proof) =>
			proof.treeSha === mergeTreeSha &&
			proof.machinery === machinery &&
			now.getTime() - Date.parse(proof.provenAt) <= MAX_PROOF_AGE_MS &&
			Date.parse(proof.provenAt) <= now.getTime() + 60_000,
	);
	const certifiedLanes = LANE_OUTPUTS.filter(
		(lane) =>
			LANE_POLICY[lane].certifiable &&
			matching.some((proof) => proof.lanes.includes(lane)),
	);
	if (certifiedLanes.length === 0) {
		return none(
			`no fresh proof of tree ${mergeTreeSha} (${proofs.length} found; the pull request is behind its base, something is ahead in the queue, or nothing certifiable ran)`,
		);
	}

	return {
		certifiedLanes,
		reason: `lane(s) ${certifiedLanes.join(', ')} ran green on this exact tree in pull-request run(s) ${matching.map((proof) => proof.runId).join(', ')}`,
	};
};

/** Port: everything the queue lookup reads from GitHub. Throws on failure. */
export type QueueProofSource = {
	pullRequestHeadSha: (pullNumber: number) => string;
	pullRequestRuns: WorkflowRunReader;
	/** Whether the run still holds the artifact with this exact name. */
	hasProofArtifact: (runId: number, artifactName: string) => boolean;
	downloadProof: (runId: number, artifactName: string) => JsonValue;
	/** ISO start time of this (merge_group) run attempt. */
	runStartedAt: (runId: number) => string;
};

const QUEUE_REF = new RegExp(
	`^(?:refs/heads/)?${DEVELOP_QUEUE_REF_PREFIX}pr-(\\d+)-[0-9a-f]{40}$`,
);

/** The pull request a develop queue ref names, or undefined for any other ref. */
export const pullNumberOfQueueRef = (ref: string): number | undefined => {
	const match = QUEUE_REF.exec(ref);

	return match === null ? undefined : Number(match[1]);
};

const proofRuns = (runs: readonly WorkflowRun[], headSha: string) =>
	runs
		.filter(
			(run) =>
				run.head_sha === headSha &&
				run.path === CERTIFYING_WORKFLOW_PATH &&
				run.event === 'pull_request' &&
				run.conclusion === 'success' &&
				run.pull_request_base_refs.length > 0 &&
				run.pull_request_base_refs.every((ref) => ref === 'develop'),
		)
		.sort((left, right) => right.id - left.id)
		.slice(0, MAX_PROOF_RUNS);

/**
 * Orchestration over the port. The proof read for a run is the one named for
 * the run's real final attempt (`run_attempt` from the run API, which is the
 * attempt the `success` conclusion belongs to), never one picked by name.
 * Throws on any lookup failure or a proof that does not describe that
 * run and attempt; a run without that artifact proves nothing.
 */
export const collectQueueProofs = (
	source: QueueProofSource,
	pullNumber: number,
): QueueProof[] => {
	const headSha = source.pullRequestHeadSha(pullNumber);
	if (!COMMIT_SHA.test(headSha)) {
		throw new Error(`pull request head "${headSha}" is not a commit SHA`);
	}
	const page = source.pullRequestRuns(headSha);
	if (page.total_count !== page.runs.length) {
		throw new Error(
			`GitHub reports ${page.total_count} run(s) for ${headSha} but returned ${page.runs.length}; the list is incomplete`,
		);
	}
	const proofs: QueueProof[] = [];
	for (const run of proofRuns(page.runs, headSha)) {
		const name = `${QUEUE_PROOF_ARTIFACT_PREFIX}${run.id}-${run.run_attempt}`;
		if (!source.hasProofArtifact(run.id, name)) {
			continue;
		}
		const proof = parseQueueProof(source.downloadProof(run.id, name));
		if (proof.runId !== run.id || proof.runAttempt !== run.run_attempt) {
			throw new Error(
				`proof ${name} does not describe run ${run.id} attempt ${run.run_attempt}; refusing it`,
			);
		}
		proofs.push(proof);
	}

	return proofs;
};

export type QueueCertificationPorts = {
	source: (repository: string) => QueueProofSource;
	revisions: RevisionReader;
};

/** Proof age is measured from the run start, so the classifier and the gate of one run agree. */
const startOfRun = (source: QueueProofSource, runId: string): Date => {
	const started = new Date(source.runStartedAt(Number(runId)));
	if (Number.isNaN(started.getTime())) {
		throw new Error('the merge_group run start time is not a valid date');
	}

	return started;
};

/**
 * Never throws: a missing input, a failed lookup or a malformed proof all mean
 * "nothing certified", which runs every lane. Only a merge_group run on the
 * develop queue is ever certified.
 */
export const certifyQueueFromEnvironment = (
	env: Record<string, string | undefined>,
	ports: QueueCertificationPorts,
): QueueCertification => {
	const pullNumber = pullNumberOfQueueRef(env.GITHUB_REF ?? '');
	const repository = env.GH_REPO ?? '';
	const sha = env.GITHUB_SHA ?? '';
	const baseSha = env.MERGE_GROUP_BASE_SHA ?? '';
	if (env.GITHUB_EVENT_NAME !== 'merge_group' || pullNumber === undefined) {
		return none('not a merge_group run on the develop merge queue');
	}
	if (repository === '' || !COMMIT_SHA.test(sha) || !COMMIT_SHA.test(baseSha)) {
		return none(
			'GH_REPO, GITHUB_SHA or MERGE_GROUP_BASE_SHA is missing or not a full commit SHA',
		);
	}
	try {
		const source = ports.source(repository);

		return certifyQueueLanes({
			mergeTreeSha: ports.revisions.treeSha(sha),
			mergeMachinery: ports.revisions.machineryEntries(sha),
			baseMachinery: ports.revisions.machineryEntries(baseSha),
			proofs: collectQueueProofs(source, pullNumber),
			now: startOfRun(source, env.GITHUB_RUN_ID ?? ''),
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);

		return none(`the queue certification lookup failed: ${message}`);
	}
};

/**
 * The gate's independent proof for a merge_group run: every skipped lane must
 * be certified, and an always-run lane may never be skipped. A run that skipped
 * nothing needs no certification.
 */
export const verifyQueueSkip = ({
	eventName,
	classifierOutputs,
	certification,
}: {
	eventName: string;
	classifierOutputs: JsonObject;
	certification: QueueCertification;
}): PushSkipVerdict => {
	if (eventName !== 'merge_group') {
		return { ok: true, reason: `event ${eventName} is not a merge_group run` };
	}
	const values = LANE_OUTPUTS.map((lane) => classifierOutputs[lane]);
	if (values.some((value) => value !== 'true' && value !== 'false')) {
		return {
			ok: false,
			reason:
				'classifier lane outputs are not literal true/false; failing closed',
		};
	}
	const skipped = LANE_OUTPUTS.filter(
		(lane) => classifierOutputs[lane] === 'false',
	);
	if (skipped.length === 0) {
		return { ok: true, reason: 'every lane ran; no certification is needed' };
	}
	const uncertified = skipped.filter(
		(lane) =>
			ALWAYS_RUN_LANES.includes(lane) ||
			!certification.certifiedLanes.includes(lane),
	);
	if (uncertified.length > 0) {
		return {
			ok: false,
			reason: `lane(s) ${uncertified.join(', ')} were skipped in the merge queue without a pull-request proof: ${certification.reason}`,
		};
	}

	return {
		ok: true,
		reason: `skipped lane(s) ${skipped.join(', ')} are certified: ${certification.reason}`,
	};
};
