import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { test } from 'vitest';

import { CERTIFYING_WORKFLOW_PATH } from './ci-develop-push-certification.ts';
import type { WorkflowRun } from './ci-develop-push-certification.ts';
import { LANE_OUTPUTS } from './ci-lane-outputs.ts';
import {
	ALWAYS_RUN_LANES,
	LANE_POLICY,
	MAX_PROOF_AGE_MS,
	QUEUE_PROOF_SCHEMA,
	buildQueueProof,
	certifyQueueFromEnvironment,
	certifyQueueLanes,
	collectQueueProofs,
	machineryFingerprint,
	parseQueueProof,
	pullNumberOfQueueRef,
	verifyQueueSkip,
} from './ci-queue-certification.ts';
import type {
	QueueProof,
	QueueProofSource,
	TreeEntry,
} from './ci-queue-certification.ts';
import type { JsonObject, JsonValue } from './json-value.ts';
import { repoRoot } from './repo-root.ts';

// #2710 step 3: a merge-queue lane is skipped only on a fresh pull-request
// proof of the same git tree; every doubt runs the lane.

const SHA = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const HEAD = 'c'.repeat(40);
const TREE_SHA = 'd'.repeat(40);
const NOW = new Date('2026-12-09T12:00:00.000Z');
const REF = `refs/heads/gh-readonly-queue/develop/pr-2710-${SHA}`;
const CERTIFIABLE = LANE_OUTPUTS.filter(
	(lane) => LANE_POLICY[lane].certifiable,
);

const entry = (filePath: string, object = '1'.repeat(40)): TreeEntry => ({
	mode: '100644',
	type: 'blob',
	object,
	path: filePath,
});

const MACHINERY: TreeEntry[] = [
	entry('.github/workflows/ci.yml'),
	entry('packages/scripts-ts/src/x.ts'),
	entry('justfile'),
];

const allRan: JsonObject = Object.fromEntries(
	LANE_OUTPUTS.map((lane) => [lane, 'true']),
);

const proofFor = (overrides: Partial<QueueProof> = {}): QueueProof => ({
	...buildQueueProof({
		machineryEntries: MACHINERY,
		treeSha: TREE_SHA,
		classifierOutputs: allRan,
		runId: 10,
		runAttempt: 1,
		now: new Date(NOW.getTime() - 60_000),
	}),
	...overrides,
});

const certify = (
	proofs: QueueProof[],
	overrides: { mergeTreeSha?: string; mergeMachinery?: TreeEntry[] } = {},
) =>
	certifyQueueLanes({
		mergeTreeSha: TREE_SHA,
		mergeMachinery: MACHINERY,
		baseMachinery: MACHINERY,
		proofs,
		now: NOW,
		...overrides,
	});

test('the lane policy names every lane, with a reason, and keeps the audited set', () => {
	assert.deepEqual(Object.keys(LANE_POLICY).sort(), [...LANE_OUTPUTS].sort());
	for (const lane of LANE_OUTPUTS) {
		assert.ok(LANE_POLICY[lane].why.length > 20, lane);
	}
	assert.deepEqual(CERTIFIABLE, ['front', 'docs', 'react']);
	assert.deepEqual(ALWAYS_RUN_LANES, ['quality', 'api', 'e2e']);
});

test('a lane whose pull-request run is a subset of the queue run can never be certifiable', () => {
	// api-test-selection.ts narrows the pull-request API shards to the touched
	// modules; if that stops being true this test must be re-audited, not edited.
	const selection = readFileSync(
		path.join(repoRoot(), 'packages/scripts-ts/src/api-test-selection.ts'),
		'utf8',
	);

	assert.match(selection, /pull_request/);
	assert.equal(LANE_POLICY.api.certifiable, false);
	assert.equal(LANE_POLICY.quality.certifiable, false);
	assert.equal(LANE_POLICY.e2e.certifiable, false);
});

test('an identical tree certifies exactly the certifiable lanes', () => {
	const result = certify([proofFor()]);

	assert.deepEqual(result.certifiedLanes, CERTIFIABLE);
});

test('a different tree certifies nothing', () => {
	const result = certify([proofFor()], { mergeTreeSha: 'e'.repeat(40) });

	assert.deepEqual(result.certifiedLanes, []);
	assert.match(result.reason, /no fresh proof of tree/);
});

test('a proof that lists a non-certifiable lane never certifies it', () => {
	const forged = proofFor({ lanes: [...LANE_OUTPUTS] });

	assert.deepEqual(certify([forged]).certifiedLanes, CERTIFIABLE);
});

test('a queue commit that edits the CI machinery certifies nothing', () => {
	for (const changed of MACHINERY) {
		const merged = MACHINERY.map((item) =>
			item === changed ? { ...item, object: '2'.repeat(40) } : item,
		);
		const result = certify(
			[proofFor({ machinery: machineryFingerprint(merged) })],
			{
				mergeMachinery: merged,
			},
		);

		assert.deepEqual(result.certifiedLanes, [], changed.path);
		assert.match(result.reason, /CI machinery/);
	}
});

test('a proof from other machinery, a stale proof and a future proof are ignored', () => {
	const other = proofFor({ machinery: 'f'.repeat(64) });
	const stale = proofFor({
		provenAt: new Date(NOW.getTime() - MAX_PROOF_AGE_MS - 1).toISOString(),
	});
	const future = proofFor({
		provenAt: new Date(NOW.getTime() + 3_600_000).toISOString(),
	});

	for (const proof of [other, stale, future]) {
		assert.deepEqual(certify([proof]).certifiedLanes, []);
	}
	assert.deepEqual(certify([]).certifiedLanes, []);
});

test('only certifiable lanes that ran in the pull request are proven', () => {
	const proof = buildQueueProof({
		machineryEntries: MACHINERY,
		treeSha: TREE_SHA,
		classifierOutputs: { ...allRan, docs: 'false' },
		runId: 1,
		runAttempt: 1,
		now: NOW,
	});

	assert.deepEqual(proof.lanes, ['front', 'react']);
});

test('the machinery fingerprint rejects an empty tree and is order and path safe', () => {
	assert.throws(() => machineryFingerprint([]), /empty/);
	assert.equal(
		machineryFingerprint(MACHINERY),
		machineryFingerprint([...MACHINERY].reverse()),
	);
	assert.notEqual(
		machineryFingerprint([entry('a\0b')]),
		machineryFingerprint([entry('a'), entry('b')]),
	);
});

test('parseQueueProof accepts its own output and rejects every deviation', () => {
	const good = proofFor();
	const json = JSON.parse(JSON.stringify(good)) as JsonObject;
	const variants: JsonObject[] = [
		{ ...json, schema: 'ci-queue-proof/1' },
		{ ...json, workflowPath: '.github/workflows/other.yml' },
		{ ...json, event: 'merge_group' },
		{ ...json, runId: '10' },
		{ ...json, provenAt: 'yesterday' },
		{ ...json, treeSha: 'abc' },
		{ ...json, machinery: 'abc' },
		{ ...json, lanes: ['unknown'] },
		{ ...json, lanes: ['front', 'front'] },
		{ ...json, lanes: null },
	];

	assert.deepEqual(parseQueueProof(json), good);
	for (const broken of variants) {
		assert.throws(
			() => parseQueueProof(broken),
			/queue proof/,
			JSON.stringify(broken),
		);
	}
	assert.throws(() => parseQueueProof('x'), /queue proof/);
	assert.equal(good.schema, QUEUE_PROOF_SCHEMA);
});

test('the queue ref names the pull request or nothing', () => {
	assert.equal(pullNumberOfQueueRef(REF), 2710);
	assert.equal(
		pullNumberOfQueueRef(`gh-readonly-queue/develop/pr-5-${SHA}`),
		5,
	);
	for (const ref of [
		'',
		'refs/heads/develop',
		`refs/heads/gh-readonly-queue/main/pr-5-${SHA}`,
		'refs/heads/gh-readonly-queue/develop/pr-x-abc',
	]) {
		assert.equal(pullNumberOfQueueRef(ref), undefined, ref);
	}
});

const prRun = (overrides: Partial<WorkflowRun> = {}): WorkflowRun => ({
	id: 10,
	head_sha: HEAD,
	head_branch: 'feature',
	path: CERTIFYING_WORKFLOW_PATH,
	event: 'pull_request',
	conclusion: 'success',
	run_attempt: 1,
	pull_request_base_refs: ['develop'],
	...overrides,
});

const source = (
	runs: WorkflowRun[],
	proofs: Record<string, QueueProof | undefined>,
	overrides: Partial<QueueProofSource> = {},
): QueueProofSource => ({
	pullRequestHeadSha: () => HEAD,
	pullRequestRuns: () => ({ runs, total_count: runs.length }),
	hasProofArtifact: (_runId, name) => proofs[name] !== undefined,
	runStartedAt: () => NOW.toISOString(),
	downloadProof: (_runId, name) =>
		JSON.parse(JSON.stringify(proofs[name])) as JsonValue,
	...overrides,
});

test('collectQueueProofs keeps only successful pull_request runs of the central workflow', () => {
	const proof = proofFor();
	const found = collectQueueProofs(
		source(
			[
				prRun(),
				prRun({ id: 11, conclusion: 'failure' }),
				prRun({ id: 12, event: 'merge_group' }),
				prRun({ id: 13, path: '.github/workflows/other.yml' }),
				prRun({ id: 14, head_sha: BASE }),
			],
			{ 'ci-queue-proof-10-1': proof },
		),
		2710,
	);

	assert.deepEqual(found, [proof]);
});

test('collectQueueProofs fails on an incomplete list, a bad head, or a proof of another run', () => {
	const proofs = { 'ci-queue-proof-10-1': proofFor() };

	assert.throws(
		() =>
			collectQueueProofs(
				source([prRun()], proofs, {
					pullRequestRuns: () => ({ runs: [prRun()], total_count: 2 }),
				}),
				1,
			),
		/incomplete/,
	);
	assert.throws(
		() =>
			collectQueueProofs(
				source([prRun()], proofs, { pullRequestHeadSha: () => 'main' }),
				1,
			),
		/not a commit SHA/,
	);
	assert.throws(
		() =>
			collectQueueProofs(
				source([prRun()], { 'ci-queue-proof-10-1': proofFor({ runId: 99 }) }),
				1,
			),
		/does not describe run 10/,
	);
});

test('the proof is the one of the run real final attempt, never a forged higher attempt', () => {
	// The run API says attempt 2. A forged attempt-99 artifact sits next to the
	// real ones; only the exact name for the real final attempt is ever read.
	const real = proofFor({ runAttempt: 2 });
	const forged = proofFor({ runAttempt: 99, lanes: ['front'] });
	const proofs = {
		'ci-queue-proof-10-1': proofFor({ runAttempt: 1 }),
		'ci-queue-proof-10-2': real,
		'ci-queue-proof-10-99': forged,
	};

	assert.deepEqual(
		collectQueueProofs(source([prRun({ run_attempt: 2 })], proofs), 1),
		[real],
	);
	// A proof whose body claims another attempt than its name is refused.
	assert.throws(
		() =>
			collectQueueProofs(
				source([prRun({ run_attempt: 2 })], {
					'ci-queue-proof-10-2': forged,
				}),
				1,
			),
		/does not describe run 10 attempt 2/,
	);
	// Only a forged artifact for an attempt the run never had: nothing is read.
	assert.deepEqual(
		collectQueueProofs(
			source([prRun({ run_attempt: 1 })], {
				'ci-queue-proof-10-99': forged,
			}),
			1,
		),
		[],
	);
});

test('a run whose pull request does not target develop proves nothing', () => {
	const proofs = { 'ci-queue-proof-10-1': proofFor() };
	for (const pull_request_base_refs of [[], ['x'], ['develop', 'x']]) {
		assert.deepEqual(
			collectQueueProofs(
				source([prRun({ pull_request_base_refs })], proofs),
				1,
			),
			[],
			JSON.stringify(pull_request_base_refs),
		);
	}
});

test('a run without an artifact proves nothing and is not an error', () => {
	assert.deepEqual(collectQueueProofs(source([prRun()], {}), 1), []);
});

const env = {
	GITHUB_EVENT_NAME: 'merge_group',
	GITHUB_REF: REF,
	GITHUB_SHA: SHA,
	MERGE_GROUP_BASE_SHA: BASE,
	GH_REPO: 'PublyApp/publyapp',
};

const ports = () => ({
	source: () => source([prRun()], { 'ci-queue-proof-10-1': proofFor() }),
	revisions: { treeSha: () => TREE_SHA, machineryEntries: () => MACHINERY },
});

test('the environment entry certifies from a green proof', () => {
	const result = certifyQueueFromEnvironment(env, ports());

	assert.deepEqual(result.certifiedLanes, CERTIFIABLE);
});

test('the environment entry fails closed on every missing input and every lookup error', () => {
	const none = (overrides: Record<string, string | undefined>) =>
		certifyQueueFromEnvironment({ ...env, ...overrides }, ports())
			.certifiedLanes;

	assert.deepEqual(none({ GITHUB_EVENT_NAME: 'push' }), []);
	assert.deepEqual(none({ GITHUB_EVENT_NAME: 'pull_request' }), []);
	assert.deepEqual(none({ GITHUB_REF: 'refs/heads/develop' }), []);
	assert.deepEqual(none({ GH_REPO: '' }), []);
	assert.deepEqual(none({ GITHUB_SHA: 'abc' }), []);
	assert.deepEqual(none({ MERGE_GROUP_BASE_SHA: undefined }), []);
	const boom = (message: string) => () => {
		throw new Error(message);
	};
	const failing = { ...ports(), source: boom('gh exploded') };
	const result = certifyQueueFromEnvironment(env, failing);
	assert.deepEqual(result.certifiedLanes, []);
	assert.match(result.reason, /gh exploded/);
	const brokenGit = {
		...ports(),
		revisions: { treeSha: boom('git exploded'), machineryEntries: () => [] },
	};
	assert.deepEqual(
		certifyQueueFromEnvironment(env, brokenGit).certifiedLanes,
		[],
	);
});

test('the gate accepts skipped lanes only when certified, and never an always-run lane', () => {
	const certification = {
		certifiedLanes: ['front', 'react'] as const,
		reason: 'proof',
	};
	const skip = (lanes: string[]): JsonObject => ({
		...allRan,
		...Object.fromEntries(lanes.map((lane) => [lane, 'false'])),
	});
	const verdict = (outputs: JsonObject, event = 'merge_group') =>
		verifyQueueSkip({
			eventName: event,
			classifierOutputs: outputs,
			certification,
		});

	assert.equal(verdict(skip([])).ok, true);
	assert.equal(verdict(skip(['front', 'react'])).ok, true);
	assert.equal(verdict(skip(['front', 'docs'])).ok, false);
	for (const lane of ALWAYS_RUN_LANES) {
		assert.equal(verdict(skip([lane])).ok, false, lane);
	}
	assert.equal(verdict({ ...allRan, front: 'maybe' }).ok, false);
	assert.equal(verdict({ front: 'false' }).ok, false);
	assert.equal(verdict(skip(['quality']), 'pull_request').ok, true);
});
