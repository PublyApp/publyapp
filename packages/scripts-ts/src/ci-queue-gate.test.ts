import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, test, vi } from 'vitest';

import { CERTIFYING_WORKFLOW_PATH } from './ci-develop-push-certification.ts';
import type { WorkflowRun } from './ci-develop-push-certification.ts';
import { LANE_OUTPUTS } from './ci-lane-outputs.ts';
import { buildQueueProof } from './ci-queue-certification.ts';
import type {
	QueueCertificationPorts,
	QueueProof,
	TreeEntry,
} from './ci-queue-certification.ts';
import {
	QUEUE_PROOF_FILE,
	retryOnce,
	verifyQueue,
	writeProof,
} from './ci-queue-gate.ts';
import type { JsonValue } from './json-value.ts';

// #2710 step 3: the merge-queue gate re-derives every skip on its own and
// fails closed; the pull-request side never fails because of an optimisation.

const SHA = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const HEAD = 'c'.repeat(40);
const TREE = 'd'.repeat(40);
const STARTED = new Date('2026-12-09T12:00:00.000Z');
const MACHINERY: TreeEntry[] = [
	{ mode: '100644', type: 'blob', object: '1'.repeat(40), path: 'justfile' },
];
const env = {
	GITHUB_EVENT_NAME: 'merge_group',
	GITHUB_REF: `refs/heads/gh-readonly-queue/develop/pr-7-${SHA}`,
	GITHUB_SHA: SHA,
	GITHUB_RUN_ID: '99',
	MERGE_GROUP_BASE_SHA: BASE,
	GH_REPO: 'PublyApp/publyapp',
	// front skipped in the queue; quality, api and e2e always run.
	CI_CLASSIFIER_OUTPUTS: JSON.stringify(
		Object.fromEntries(
			LANE_OUTPUTS.map((lane) => [lane, lane === 'front' ? 'false' : 'true']),
		),
	),
};

const proofOf = (overrides: Partial<QueueProof> = {}): JsonValue =>
	JSON.parse(
		JSON.stringify({
			...buildQueueProof({
				machineryEntries: MACHINERY,
				treeSha: TREE,
				classifierOutputs: Object.fromEntries(
					LANE_OUTPUTS.map((lane) => [lane, 'true']),
				),
				runId: 10,
				runAttempt: 1,
				now: new Date(STARTED.getTime() - 60_000),
			}),
			...overrides,
		}),
	) as JsonValue;

const run: WorkflowRun = {
	id: 10,
	head_sha: HEAD,
	head_branch: 'feature',
	path: CERTIFYING_WORKFLOW_PATH,
	event: 'pull_request',
	conclusion: 'success',
	run_attempt: 1,
	pull_request_base_refs: ['develop'],
};

const portsWith = (
	proof: () => JsonValue,
	treeSha = TREE,
	startedAt = STARTED.toISOString(),
): QueueCertificationPorts => ({
	source: () => ({
		pullRequestHeadSha: () => HEAD,
		pullRequestRuns: () => ({ runs: [run], total_count: 1 }),
		hasProofArtifact: () => true,
		downloadProof: proof,
		runStartedAt: () => startedAt,
	}),
	revisions: { treeSha: () => treeSha, machineryEntries: () => MACHINERY },
});

beforeEach(() => {
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
});
afterEach(() => {
	vi.restoreAllMocks();
});

test('a skip certified by a fresh proof of the same tree passes', () => {
	assert.equal(
		verifyQueue(
			env,
			portsWith(() => proofOf()),
		),
		true,
	);
});

test('a run that skipped nothing passes without any proof', () => {
	const all = {
		...env,
		CI_CLASSIFIER_OUTPUTS: JSON.stringify(
			Object.fromEntries(LANE_OUTPUTS.map((lane) => [lane, 'true'])),
		),
	};
	const broken = portsWith(() => {
		throw new Error('no proof');
	});

	assert.equal(verifyQueue(all, broken), true);
});

test('any re-check mismatch fails the gate', () => {
	assert.equal(
		verifyQueue(
			env,
			portsWith(() => proofOf(), 'e'.repeat(40)),
		),
		false,
	);
	assert.equal(
		verifyQueue(
			env,
			portsWith(() => proofOf({ machinery: 'x'.repeat(64) })),
		),
		false,
	);
	const lanes = proofOf({ lanes: ['docs'] });
	assert.equal(
		verifyQueue(
			env,
			portsWith(() => lanes),
		),
		false,
	);
	const quality = {
		...env,
		CI_CLASSIFIER_OUTPUTS: JSON.stringify(
			Object.fromEntries(LANE_OUTPUTS.map((lane) => [lane, 'false'])),
		),
	};
	assert.equal(
		verifyQueue(
			quality,
			portsWith(() => proofOf()),
		),
		false,
	);
});

test('a stale, future-dated, missing or malformed proof fails closed', () => {
	const day = 24 * 60 * 60 * 1000;
	const stale = proofOf({
		provenAt: new Date(STARTED.getTime() - day - 1000).toISOString(),
	});
	assert.equal(
		verifyQueue(
			env,
			portsWith(() => stale),
		),
		false,
	);
	const future = proofOf({
		provenAt: new Date(STARTED.getTime() + 3_600_000).toISOString(),
	});
	assert.equal(
		verifyQueue(
			env,
			portsWith(() => future),
		),
		false,
	);
	const missing: QueueCertificationPorts = {
		...portsWith(() => proofOf()),
		source: () => ({
			...portsWith(() => proofOf()).source('r'),
			hasProofArtifact: () => false,
		}),
	};
	assert.equal(verifyQueue(env, missing), false);
	assert.equal(
		verifyQueue(
			env,
			portsWith(() => ({ schema: 'nope' })),
		),
		false,
	);
	assert.equal(
		verifyQueue(
			env,
			portsWith(() => 'garbage'),
		),
		false,
	);
	assert.equal(
		verifyQueue(
			{ ...env, CI_CLASSIFIER_OUTPUTS: 'not json' },
			portsWith(() => proofOf()),
		),
		false,
	);
});

test('proof age is measured from the run start, not from the moment of the check', () => {
	const proof = proofOf({
		provenAt: new Date(STARTED.getTime() - 23.9 * 3_600_000).toISOString(),
	});

	assert.equal(
		verifyQueue(
			env,
			portsWith(() => proof),
		),
		true,
	);
	assert.equal(
		verifyQueue(
			env,
			portsWith(() => proof, TREE, 'not a date'),
		),
		false,
	);
});

test('a GitHub API error is retried once, then the gate fails', () => {
	let calls = 0;
	const flaky = retryOnce(() => {
		calls += 1;
		if (calls === 1) {
			throw new Error('502');
		}

		return 'ok';
	});
	assert.equal(flaky(), 'ok');
	assert.equal(calls, 2);

	let failures = 0;
	const dead = retryOnce(() => {
		failures += 1;
		throw new Error('gh down');
	});
	assert.throws(dead, /gh down/);
	assert.equal(failures, 2);

	assert.equal(
		verifyQueue(
			env,
			portsWith(() => {
				throw new Error('gh down');
			}),
		),
		false,
	);
});

test('the pull-request side writes the proof, and a failure only warns', () => {
	const directory = mkdtempSync(path.join(tmpdir(), 'queue-gate-test-'));
	const previous = process.cwd();
	process.chdir(directory);
	try {
		const prEnv = {
			GITHUB_RUN_ID: '10',
			GITHUB_RUN_ATTEMPT: '1',
			CI_CLASSIFIER_OUTPUTS: JSON.stringify({ front: 'true', docs: 'false' }),
		};
		const revisions = {
			treeSha: () => TREE,
			machineryEntries: () => MACHINERY,
		};
		assert.equal(writeProof(prEnv, revisions, STARTED), true);
		const written = JSON.parse(
			readFileSync(path.join(directory, QUEUE_PROOF_FILE), 'utf8'),
		) as QueueProof;
		assert.equal(written.treeSha, TREE);
		assert.deepEqual(written.lanes, ['front']);
		assert.equal(written.runId, 10);

		const broken = {
			treeSha: () => {
				throw new Error('git exploded');
			},
			machineryEntries: () => MACHINERY,
		};
		const other = mkdtempSync(path.join(tmpdir(), 'queue-gate-test-'));
		process.chdir(other);
		assert.equal(writeProof(prEnv, broken, STARTED), false);
		const empty = JSON.parse(
			readFileSync(path.join(other, QUEUE_PROOF_FILE), 'utf8'),
		) as QueueProof;
		assert.deepEqual(empty.lanes, []);
		assert.equal(empty.treeSha, '0'.repeat(40));
		assert.equal(
			writeProof({ ...prEnv, CI_CLASSIFIER_OUTPUTS: '[' }, revisions),
			false,
		);
	} finally {
		process.chdir(previous);
	}
});
