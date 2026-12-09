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
// same workflow already proved green on IDENTICAL lane inputs. Pattern:
// Strategy (one input policy per lane) behind a ports-and-adapters boundary
// (tree and proof lookups are ports; `git` and `gh` are the adapters) around
// one pure decision. It extends the develop-push certification (#2604): same
// run list, same completeness check, same workflow-path trust. Any doubt,
// error or ambiguity certifies nothing, which runs every lane.

/** Format tag of the proof a pull-request run publishes; bump on any change. */
export const QUEUE_PROOF_SCHEMA = 'ci-queue-proof/1';

/** Artifact name prefix; the full name is `<prefix><runId>-<runAttempt>`. */
export const QUEUE_PROOF_ARTIFACT_PREFIX = 'ci-queue-proof-';

/** The only lane never certified: the full e2e suite always runs in the queue. */
export const ALWAYS_RUN_LANES: readonly LaneOutput[] = ['e2e'];

/**
 * A proof older than this is ignored: some lanes (dependency audits) read
 * advisory databases, so a result must not be reused after a day.
 */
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

/** Port: the full recursive tree of one commit. Throws on any failure. */
export type TreeReader = (rev: string) => readonly TreeEntry[];

/** Paths a policy matches: whole directories (trailing slash) or exact files. */
export type PathSet = {
	prefixes: readonly string[];
	exact: readonly string[];
};

const pathSetMatches = (set: PathSet, filePath: string): boolean =>
	set.exact.includes(filePath) ||
	set.prefixes.some((prefix) => filePath.startsWith(prefix));

const BACKEND_ONLY: PathSet = {
	prefixes: [
		'apps/api/',
		'apps/apphost/',
		'docs/',
		'packages/lint-cs/',
		'packages/scripts-cs/',
	],
	exact: [],
};

/**
 * Strategy table. A lane's inputs are EVERY path except the ones listed here,
 * so a path nobody classified (a new top-level folder, a root config file)
 * counts as an input of every lane: unknown paths fail closed. Each entry is
 * a directory the lane provably never reads; a test pins every entry outside
 * the lane's own `LANE_PATTERNS` regex. `quality` and `docs` read the whole
 * repository, so they ignore nothing and certify only on identical trees.
 */
export const LANE_INPUT_IGNORES: Record<LaneOutput, PathSet> = {
	quality: { prefixes: [], exact: [] },
	docs: { prefixes: [], exact: [] },
	e2e: { prefixes: [], exact: [] },
	api: {
		prefixes: [
			'apps/front/',
			'docs/',
			'packages/lint-ts/',
			'packages/_tsconfig/',
		],
		exact: [],
	},
	front: BACKEND_ONLY,
	react: BACKEND_ONLY,
};

/**
 * The CI machinery itself. It must be byte-identical to the queue's base
 * commit, so a pull request that edits the workflow or the proof writer can
 * never certify itself.
 */
export const MACHINERY: PathSet = {
	prefixes: ['.github/', 'packages/scripts-ts/'],
	exact: ['justfile'],
};

const sha256 = (lines: readonly string[]): string =>
	createHash('sha256').update(lines.join('\n')).digest('hex');

const fingerprintOf = (
	entries: readonly TreeEntry[],
	keep: (filePath: string) => boolean,
): string => {
	if (entries.length === 0) {
		throw new Error('an empty tree cannot be fingerprinted');
	}

	return sha256(
		entries
			.filter((entry) => keep(entry.path))
			.map(
				(entry) => `${entry.mode} ${entry.type} ${entry.object} ${entry.path}`,
			)
			.sort(),
	);
};

/** Fingerprint of every path the lane may read. Pure; throws on an empty tree. */
export const laneFingerprint = (
	entries: readonly TreeEntry[],
	lane: LaneOutput,
): string =>
	fingerprintOf(
		entries,
		(filePath) => !pathSetMatches(LANE_INPUT_IGNORES[lane], filePath),
	);

/** Fingerprint of the CI machinery paths only. */
export const machineryFingerprint = (entries: readonly TreeEntry[]): string =>
	fingerprintOf(entries, (filePath) => pathSetMatches(MACHINERY, filePath));

const HEX_64 = /^[0-9a-f]{64}$/;

/** Lane fingerprints a proof carries, one optional entry per lane. */
export type ProvenLanes = { [Lane in LaneOutput]?: string };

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
	lanes: ProvenLanes;
};

/**
 * Builds the proof from the tested tree. Only lanes that actually ran
 * (classifier `true`) are proven, and the always-run lanes never are.
 */
export const buildQueueProof = ({
	entries,
	treeSha,
	classifierOutputs,
	runId,
	runAttempt,
	now,
}: {
	entries: readonly TreeEntry[];
	treeSha: string;
	classifierOutputs: JsonObject;
	runId: number;
	runAttempt: number;
	now: Date;
}): QueueProof => {
	const lanes: ProvenLanes = {};
	for (const lane of LANE_OUTPUTS) {
		if (
			classifierOutputs[lane] === 'true' &&
			!ALWAYS_RUN_LANES.includes(lane)
		) {
			lanes[lane] = laneFingerprint(entries, lane);
		}
	}

	return {
		schema: QUEUE_PROOF_SCHEMA,
		workflowPath: CERTIFYING_WORKFLOW_PATH,
		event: 'pull_request',
		runId,
		runAttempt,
		provenAt: now.toISOString(),
		treeSha,
		machinery: machineryFingerprint(entries),
		lanes,
	};
};

const isLaneName = (value: string): value is LaneOutput =>
	LANE_OUTPUTS.some((lane) => lane === value);

const parseLanes = (value: JsonValue | undefined) => {
	if (!isRecord(value)) {
		throw new Error('queue proof lanes is not an object');
	}
	const lanes: ProvenLanes = {};
	for (const [name, fingerprint] of Object.entries(value)) {
		if (
			!isLaneName(name) ||
			typeof fingerprint !== 'string' ||
			!HEX_64.test(fingerprint)
		) {
			throw new Error(`queue proof lane "${name}" is malformed`);
		}
		lanes[name] = fingerprint;
	}

	return lanes;
};

/** Strict decode of a downloaded proof; throws on any deviation. */
export const parseQueueProof = (value: JsonValue): QueueProof => {
	if (!isRecord(value) || value.schema !== QUEUE_PROOF_SCHEMA) {
		throw new Error(`queue proof is not a ${QUEUE_PROOF_SCHEMA} object`);
	}
	const { workflowPath, event, runId, runAttempt, provenAt, treeSha } = value;
	const { machinery } = value;
	if (
		workflowPath !== CERTIFYING_WORKFLOW_PATH ||
		event !== 'pull_request' ||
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
		workflowPath,
		event,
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
 * Pure decision. A lane is certified when a fresh proof carries the same
 * lane fingerprint over the queue commit's tree, AND the CI machinery of the
 * queue commit equals the base commit's (and the proof's). Anything else
 * leaves the lane uncertified.
 */
export const certifyQueueLanes = ({
	mergeEntries,
	baseEntries,
	proofs,
	now,
}: {
	mergeEntries: readonly TreeEntry[];
	baseEntries: readonly TreeEntry[];
	proofs: readonly QueueProof[];
	now: Date;
}): QueueCertification => {
	const machinery = machineryFingerprint(mergeEntries);
	if (machinery !== machineryFingerprint(baseEntries)) {
		return none(
			'the queue commit changes the CI machinery (.github/, packages/scripts-ts/, justfile) relative to its base, so a pull-request proof cannot be trusted',
		);
	}
	const fresh = proofs.filter(
		(proof) =>
			proof.machinery === machinery &&
			now.getTime() - Date.parse(proof.provenAt) <= MAX_PROOF_AGE_MS &&
			Date.parse(proof.provenAt) <= now.getTime() + 60_000,
	);
	if (fresh.length === 0) {
		return none(
			`no fresh pull-request proof (${proofs.length} found) with the same CI machinery`,
		);
	}
	const certifiedLanes = LANE_OUTPUTS.filter((lane) => {
		if (ALWAYS_RUN_LANES.includes(lane)) {
			return false;
		}
		const fingerprint = laneFingerprint(mergeEntries, lane);

		return fresh.some((proof) => proof.lanes[lane] === fingerprint);
	});
	if (certifiedLanes.length === 0) {
		return none(
			`${fresh.length} fresh proof(s) found but no lane has identical inputs on the queue commit (the pull request is behind its base or something is ahead in the queue)`,
		);
	}

	return {
		certifiedLanes,
		reason: `lane(s) ${certifiedLanes.join(', ')} have inputs identical to a green pull-request run (${fresh.map((proof) => proof.runId).join(', ')})`,
	};
};

/** Port: everything the queue lookup reads from GitHub. Throws on failure. */
export type QueueProofSource = {
	pullRequestHeadSha: (pullNumber: number) => string;
	pullRequestRuns: WorkflowRunReader;
	/** Names of the proof artifacts one run uploaded (none when expired). */
	proofArtifactNames: (runId: number) => readonly string[];
	downloadProof: (runId: number, artifactName: string) => JsonValue;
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
				run.conclusion === 'success',
		)
		.sort((left, right) => right.id - left.id)
		.slice(0, MAX_PROOF_RUNS);

/** The artifact of the run's highest attempt, or undefined when none exists. */
export const latestProofArtifact = (
	runId: number,
	names: readonly string[],
): string | undefined => {
	const prefix = `${QUEUE_PROOF_ARTIFACT_PREFIX}${runId}-`;
	let best: { attempt: number; name: string } | undefined;
	for (const name of names) {
		const suffix = name.startsWith(prefix) ? name.slice(prefix.length) : '';
		if (/^\d+$/.test(suffix) && Number(suffix) > (best?.attempt ?? 0)) {
			best = { attempt: Number(suffix), name };
		}
	}

	return best?.name;
};

/**
 * Orchestration over the port. Throws on any lookup failure or an untrusted
 * proof (wrong run id or attempt); a run without an artifact only proves
 * nothing.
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
		const name = latestProofArtifact(run.id, source.proofArtifactNames(run.id));
		if (name === undefined) {
			continue;
		}
		const proof = parseQueueProof(source.downloadProof(run.id, name));
		if (
			proof.runId !== run.id ||
			name !== `${QUEUE_PROOF_ARTIFACT_PREFIX}${run.id}-${proof.runAttempt}`
		) {
			throw new Error(
				`proof ${name} does not describe run ${run.id}; refusing it`,
			);
		}
		proofs.push(proof);
	}

	return proofs;
};

export type QueueCertificationPorts = {
	source: (repository: string) => QueueProofSource;
	trees: TreeReader;
	now: () => Date;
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
		return certifyQueueLanes({
			mergeEntries: ports.trees(sha),
			baseEntries: ports.trees(baseSha),
			proofs: collectQueueProofs(ports.source(repository), pullNumber),
			now: ports.now(),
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
