import assert from 'node:assert/strict';

import { test } from 'vitest';

import { LANE_PATTERNS } from './ci-changed-paths.ts';
import { CERTIFYING_WORKFLOW_PATH } from './ci-develop-push-certification.ts';
import type { WorkflowRun } from './ci-develop-push-certification.ts';
import { LANE_OUTPUTS } from './ci-lane-outputs.ts';
import {
	ALWAYS_RUN_LANES,
	LANE_INPUT_IGNORES,
	MACHINERY,
	MAX_PROOF_AGE_MS,
	QUEUE_PROOF_SCHEMA,
	buildQueueProof,
	certifyQueueFromEnvironment,
	certifyQueueLanes,
	collectQueueProofs,
	laneFingerprint,
	latestProofArtifact,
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

// #2710 step 3: a merge-queue lane is skipped only on a fresh pull-request
// proof over identical lane inputs; every doubt runs the lane.

const SHA = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const HEAD = 'c'.repeat(40);
const NOW = new Date('2026-12-09T12:00:00.000Z');
const REF = `refs/heads/gh-readonly-queue/develop/pr-2710-${SHA}`;

const entry = (path: string, object = '1'.repeat(40)): TreeEntry => ({
	mode: '100644',
	type: 'blob',
	object,
	path,
});

const TREE: TreeEntry[] = [
	entry('apps/api/a.cs'),
	entry('apps/front/b.ts'),
	entry('docs/c.md'),
	entry('packages/scripts-ts/src/x.ts'),
	entry('.github/workflows/ci.yml'),
	entry('justfile'),
	entry('NEW-ROOT-FILE'),
];

const withChange = (tree: TreeEntry[], path: string): TreeEntry[] =>
	tree.map((item) =>
		item.path === path ? { ...item, object: '2'.repeat(40) } : item,
	);

const allRan: JsonObject = Object.fromEntries(
	LANE_OUTPUTS.map((lane) => [lane, 'true']),
);

const proofFor = (
	tree: TreeEntry[],
	overrides: Partial<QueueProof> = {},
): QueueProof => ({
	...buildQueueProof({
		entries: tree,
		treeSha: HEAD,
		classifierOutputs: allRan,
		runId: 10,
		runAttempt: 1,
		now: new Date(NOW.getTime() - 60_000),
	}),
	...overrides,
});

const certify = (
	proofs: QueueProof[],
	mergeEntries = TREE,
	baseEntries = TREE,
) => certifyQueueLanes({ mergeEntries, baseEntries, proofs, now: NOW });

test('the lane input map names every lane and keeps each ignore outside the lane own pattern', () => {
	assert.deepEqual(
		Object.keys(LANE_INPUT_IGNORES).sort(),
		[...LANE_OUTPUTS].sort(),
	);
	for (const lane of LANE_OUTPUTS) {
		for (const prefix of LANE_INPUT_IGNORES[lane].prefixes) {
			assert.equal(
				new RegExp(LANE_PATTERNS[lane]).test(`${prefix}sample.file`),
				false,
				`${lane} ignores ${prefix}, which its own LANE_PATTERNS entry reads`,
			);
		}
	}
});

test('an identical tree certifies every lane except e2e', () => {
	const result = certify([proofFor(TREE)]);

	assert.deepEqual(
		result.certifiedLanes,
		LANE_OUTPUTS.filter((lane) => !ALWAYS_RUN_LANES.includes(lane)),
	);
	assert.equal(result.certifiedLanes.includes('e2e'), false);
});

test('a change in a lane-ignored folder keeps that lane certified but not the others', () => {
	const result = certify([proofFor(TREE)], withChange(TREE, 'apps/front/b.ts'));

	assert.deepEqual(result.certifiedLanes, ['api']);
});

test('a change in an api input leaves the api lane uncertified', () => {
	const result = certify([proofFor(TREE)], withChange(TREE, 'apps/api/a.cs'));

	assert.equal(result.certifiedLanes.includes('api'), false);
	assert.equal(result.certifiedLanes.includes('front'), true);
});

test('an unclassified new path counts as an input of every lane', () => {
	const changed = withChange(TREE, 'NEW-ROOT-FILE');
	const added = [...TREE, entry('brand-new-folder/file.txt')];

	for (const mergeEntries of [changed, added]) {
		assert.deepEqual(
			certify([proofFor(TREE)], mergeEntries).certifiedLanes,
			[],
		);
	}
});

test('a queue commit that edits the CI machinery certifies nothing', () => {
	for (const path of [
		'.github/workflows/ci.yml',
		'packages/scripts-ts/src/x.ts',
		'justfile',
	]) {
		const merged = withChange(TREE, path);
		const result = certify([proofFor(merged)], merged, TREE);

		assert.deepEqual(result.certifiedLanes, [], path);
		assert.match(result.reason, /CI machinery/);
	}
});

test('a proof from other machinery, a stale proof and a future proof are ignored', () => {
	const other = proofFor(TREE, { machinery: 'f'.repeat(64) });
	const stale = proofFor(TREE, {
		provenAt: new Date(NOW.getTime() - MAX_PROOF_AGE_MS - 1).toISOString(),
	});
	const future = proofFor(TREE, {
		provenAt: new Date(NOW.getTime() + 3_600_000).toISOString(),
	});

	for (const proof of [other, stale, future]) {
		assert.deepEqual(certify([proof]).certifiedLanes, []);
	}
	assert.deepEqual(certify([]).certifiedLanes, []);
});

test('only lanes that ran in the pull request are proven', () => {
	const proof = buildQueueProof({
		entries: TREE,
		treeSha: HEAD,
		classifierOutputs: { ...allRan, api: 'false', e2e: 'true' },
		runId: 1,
		runAttempt: 1,
		now: NOW,
	});

	assert.equal('api' in proof.lanes, false);
	assert.equal('e2e' in proof.lanes, false);
	assert.equal(proof.lanes.front, laneFingerprint(TREE, 'front'));
	assert.equal(proof.machinery, machineryFingerprint(TREE));
});

test('an empty tree throws instead of fingerprinting', () => {
	assert.throws(() => laneFingerprint([], 'api'), /empty tree/);
});

test('the machinery set covers the workflow, the scripts and the justfile', () => {
	assert.deepEqual([...MACHINERY.prefixes].sort(), [
		'.github/',
		'packages/scripts-ts/',
	]);
	assert.deepEqual(MACHINERY.exact, ['justfile']);
});

test('parseQueueProof accepts its own output and rejects every deviation', () => {
	const good = proofFor(TREE);
	const json = JSON.parse(JSON.stringify(good)) as JsonObject;

	assert.deepEqual(parseQueueProof(json), good);
	const variants: JsonObject[] = [
		{ ...json, schema: 'ci-queue-proof/0' },
		{ ...json, workflowPath: '.github/workflows/other.yml' },
		{ ...json, event: 'merge_group' },
		{ ...json, runId: '10' },
		{ ...json, provenAt: 'yesterday' },
		{ ...json, treeSha: 'abc' },
		{ ...json, machinery: 'abc' },
		{ ...json, lanes: { api: 'abc' } },
		{ ...json, lanes: { unknown: 'f'.repeat(64) } },
		{ ...json, lanes: null },
	];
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

test('the highest attempt of the run own proof artifact wins', () => {
	assert.equal(
		latestProofArtifact(10, [
			'ci-queue-proof-10-1',
			'ci-queue-proof-10-3',
			'ci-queue-proof-10-2',
			'ci-queue-proof-11-9',
			'ci-queue-proof-10-x',
			'other',
		]),
		'ci-queue-proof-10-3',
	);
	assert.equal(latestProofArtifact(10, ['ci-queue-proof-11-1']), undefined);
});

const prRun = (overrides: Partial<WorkflowRun> = {}): WorkflowRun => ({
	id: 10,
	head_sha: HEAD,
	head_branch: 'feature',
	path: CERTIFYING_WORKFLOW_PATH,
	event: 'pull_request',
	conclusion: 'success',
	...overrides,
});

const source = (
	runs: WorkflowRun[],
	proofs: Record<string, QueueProof | undefined>,
	overrides: Partial<QueueProofSource> = {},
): QueueProofSource => ({
	pullRequestHeadSha: () => HEAD,
	pullRequestRuns: () => ({ runs, total_count: runs.length }),
	proofArtifactNames: (runId) =>
		Object.keys(proofs).filter((name) =>
			name.startsWith(`ci-queue-proof-${runId}-`),
		),
	downloadProof: (_runId, name) =>
		JSON.parse(JSON.stringify(proofs[name])) as JsonValue,
	...overrides,
});

test('collectQueueProofs keeps only successful pull_request runs of the central workflow', () => {
	const proof = proofFor(TREE);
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
	const proof = proofFor(TREE);
	const proofs = { 'ci-queue-proof-10-1': proof };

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
				source([prRun()], {
					'ci-queue-proof-10-1': proofFor(TREE, { runId: 99 }),
				}),
				1,
			),
		/does not describe run 10/,
	);
	assert.throws(
		() =>
			collectQueueProofs(
				source([prRun()], {
					'ci-queue-proof-10-1': proofFor(TREE, { runAttempt: 2 }),
				}),
				1,
			),
		/does not describe run 10/,
	);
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

const ports = (overrides: { source?: QueueProofSource } = {}) => ({
	source: () =>
		overrides.source ??
		source([prRun()], { 'ci-queue-proof-10-1': proofFor(TREE) }),
	trees: () => TREE,
	now: () => NOW,
});

test('the environment entry certifies from a green proof', () => {
	const result = certifyQueueFromEnvironment(env, ports());

	assert.equal(result.certifiedLanes.length, 5);
});

test('the environment entry fails closed on every missing input and every lookup error', () => {
	const none = (overrides: Record<string, string | undefined>, p = ports()) =>
		certifyQueueFromEnvironment({ ...env, ...overrides }, p).certifiedLanes;

	assert.deepEqual(none({ GITHUB_EVENT_NAME: 'push' }), []);
	assert.deepEqual(none({ GITHUB_EVENT_NAME: 'pull_request' }), []);
	assert.deepEqual(none({ GITHUB_REF: 'refs/heads/develop' }), []);
	assert.deepEqual(none({ GH_REPO: '' }), []);
	assert.deepEqual(none({ GITHUB_SHA: 'abc' }), []);
	assert.deepEqual(none({ MERGE_GROUP_BASE_SHA: undefined }), []);
	const failing = {
		...ports(),
		source: () => {
			throw new Error('gh exploded');
		},
	};
	const result = certifyQueueFromEnvironment(env, failing);
	assert.deepEqual(result.certifiedLanes, []);
	assert.match(result.reason, /gh exploded/);
	const brokenTree = {
		...ports(),
		trees: () => {
			throw new Error('git exploded');
		},
	};
	assert.deepEqual(
		certifyQueueFromEnvironment(env, brokenTree).certifiedLanes,
		[],
	);
});

test('the gate accepts skipped lanes only when certified, and never e2e', () => {
	const certification = {
		certifiedLanes: ['api', 'front'] as const,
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
	assert.equal(verdict(skip(['api', 'front'])).ok, true);
	assert.equal(verdict(skip(['api', 'quality'])).ok, false);
	assert.equal(verdict(skip(['e2e'])).ok, false);
	assert.equal(verdict({ ...allRan, api: 'maybe' }).ok, false);
	assert.equal(verdict({ api: 'false' }).ok, false);
	assert.equal(verdict(skip(['quality']), 'pull_request').ok, true);
	assert.equal(
		verifyQueueSkip({
			eventName: 'merge_group',
			classifierOutputs: skip(['api']),
			certification: { certifiedLanes: [], reason: 'nothing' },
		}).ok,
		false,
	);
});
