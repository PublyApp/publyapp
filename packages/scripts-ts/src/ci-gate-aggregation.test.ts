import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { test } from 'vitest';
import { parse } from 'yaml';

import {
	CENTRAL_CI_EVENTS,
	CENTRAL_PARENT_KEYS,
	EXPECTED_UPSTREAM_JOB_KEYS,
	aggregateCiGate,
	expectedJobIfExpression,
	expectedUpstreamJobKeys,
	parentIsExpected,
	validateCiLaneResult,
} from './check-ci-gate-aggregation.ts';
import { createCiLaneResult } from './ci-lane-result.ts';
import { repoRoot } from './repo-root.ts';

// Proves the central gate's artifact aggregation fails closed: all 33 expected
// lane artifacts must exist, carry the exact run identity and step set, match
// classifier relevance, and report successful required work. It also checks
// that ci.yml invokes this aggregator from the sole final-gate topology.

const workflowsDirectory = path.join(repoRoot(), '.github/workflows');

test('requires the exact 33 upstream artifact keys', () => {
	assert.equal(EXPECTED_UPSTREAM_JOB_KEYS.length, 33);
	assert.deepEqual(EXPECTED_UPSTREAM_JOB_KEYS, [
		'classify',
		'quality-js',
		'quality-dotnet',
		'guards',
		'docs-react',
		'front-build',
		'front-guards',
		'front-quality',
		'audit-development',
		'audit-production',
		'api/1',
		'api/2',
		'api/3',
		'api/4',
		'api/5',
		'api/6',
		'api/7',
		'api/8',
		'api-build',
		'api-contract',
		'front-vitest/1',
		'front-vitest/2',
		'front-vitest/3',
		'front-vitest/4',
		'e2e-build',
		'e2e-smoke',
		'e2e-test/1',
		'e2e-test/2',
		'e2e-test/3',
		'e2e-test/4',
		'e2e-test/5',
		'e2e-test/6',
		'e2e-cleanup',
	]);
});

const laneOutputs = (overrides: Partial<Record<string, string>> = {}) => ({
	quality: 'false',
	front: 'false',
	api: 'false',
	e2e: 'false',
	docs: 'false',
	react: 'false',
	...overrides,
});

test('a C#-only pull_request expects no front or off-event e2e artifact', () => {
	const keys = expectedUpstreamJobKeys(
		laneOutputs({ quality: 'true', api: 'true', e2e: 'true' }),
		'pull_request',
	);

	assert.equal(keys.length, 20);
	for (const skipped of [
		'front-build',
		'front-guards',
		'front-quality',
		'front-vitest/1',
		'front-vitest/4',
		'e2e-test/1',
		'e2e-test/6',
	]) {
		assert.ok(!keys.includes(skipped), `${skipped} must not be expected`);
	}
	assert.ok(keys.includes('e2e-smoke'));
	assert.ok(keys.includes('api-contract'));
	assert.ok(keys.includes('docs-react'));
});

test('a docs-only run keeps the always-applicable guards job and docs-react', () => {
	const keys = expectedUpstreamJobKeys(
		laneOutputs({ docs: 'true' }),
		'pull_request',
	);

	assert.deepEqual(keys, ['classify', 'guards', 'docs-react']);
});

test('a push run expects the e2e image build and cleanup but not either test lane', () => {
	const keys = expectedUpstreamJobKeys(laneOutputs({ e2e: 'true' }), 'push');

	assert.deepEqual(keys, ['classify', 'guards', 'e2e-build', 'e2e-cleanup']);

	const centralResults = Object.fromEntries(
		CENTRAL_PARENT_KEYS.map((parent) => [
			parent,
			parentIsExpected(parent, keys) ? 'success' : 'skipped',
		]),
	);
	const result = aggregateCiGate({
		run_id: 42,
		run_attempt: 1,
		event_sha: 'event-sha',
		event_name: 'push',
		workflow_path: '.github/workflows/ci.yml',
		workflow_ref:
			'PublyApp/publyapp/.github/workflows/ci.yml@refs/heads/develop',
		classifier: { result: 'success', outputs: laneOutputs({ e2e: 'true' }) },
		records: [],
		central_results: centralResults,
	});

	assert.deepEqual(result.expected_keys, [
		'classify',
		'guards',
		'e2e-build',
		'e2e-cleanup',
	]);
	assert.ok(
		!result.failures.some((failure) =>
			/central parent e2e-(build|cleanup|smoke|test)/.test(failure),
		),
		result.failures.join('\n'),
	);
});

test('the canonical event set drives the known-event derivation', () => {
	assert.deepEqual(CENTRAL_CI_EVENTS, ['pull_request', 'merge_group', 'push']);
	for (const eventName of CENTRAL_CI_EVENTS) {
		assert.deepEqual(
			expectedUpstreamJobKeys(laneOutputs(), eventName),
			['classify', 'guards'],
			`${eventName} must be known, not the fail-closed fallback`,
		);
	}
});

test('a job owning an always-applicable lane is never skipped or dropped', () => {
	// `guards` owns the tracked-file guards, api-path coverage and the quality
	// ratchet, none of which is classifier-gated: skipping the job would drop
	// those checks. It must stay unconditional and always be expected, whatever
	// the classifier says.
	assert.equal(expectedJobIfExpression('guards'), 'always()');
	for (const eventName of ['pull_request', 'merge_group', 'push']) {
		assert.ok(
			expectedUpstreamJobKeys(laneOutputs(), eventName).includes('guards'),
			`guards must be expected on ${eventName} even when every lane is false`,
		);
	}
});

test('expected keys and parent modes fail closed on unknown inputs', () => {
	assert.equal(
		expectedUpstreamJobKeys(laneOutputs({ quality: 'maybe' }), 'pull_request')
			.length,
		EXPECTED_UPSTREAM_JOB_KEYS.length,
	);
	assert.equal(
		expectedUpstreamJobKeys(laneOutputs(), 'workflow_dispatch').length,
		EXPECTED_UPSTREAM_JOB_KEYS.length,
	);
});

test('a failed classifier falls back to the full expected artifact set', () => {
	const result = aggregateCiGate({
		run_id: 42,
		run_attempt: 1,
		event_sha: 'event-sha',
		event_name: 'pull_request',
		classifier: { result: 'failure', outputs: laneOutputs() },
		records: [],
	});

	assert.equal(result.expected_keys.length, EXPECTED_UPSTREAM_JOB_KEYS.length);
	assert.deepEqual(result.expected_keys, [...EXPECTED_UPSTREAM_JOB_KEYS]);
	assert.ok(result.failures.includes('missing upstream result api/1'));
	assert.ok(result.failures.includes('missing upstream result api-contract'));
	assert.ok(result.failures.includes('missing upstream result e2e-test/6'));
});

test('job-level if binds the classifier lane and the owning event', () => {
	assert.equal(
		expectedJobIfExpression('front-vitest'),
		"always() && needs.classify.result == 'success' && needs.classify.outputs.front == 'true'",
	);
	assert.equal(
		expectedJobIfExpression('e2e-test'),
		"always() && github.event_name == 'merge_group' && needs.classify.result == 'success' && needs.classify.outputs.e2e == 'true'",
	);
	assert.equal(
		expectedJobIfExpression('docs-react'),
		"always() && needs.classify.result == 'success' && (needs.classify.outputs.quality == 'true' || needs.classify.outputs.docs == 'true' || needs.classify.outputs.react == 'true')",
	);
});

test('a relevant parent skipped is rejected, an inapplicable parent skipped is accepted', () => {
	const base = {
		run_id: 42,
		run_attempt: 1,
		event_sha: 'event-sha',
		event_name: 'pull_request',
		workflow_path: '.github/workflows/ci.yml',
		workflow_ref:
			'PublyApp/publyapp/.github/workflows/ci.yml@refs/pull/42/merge',
		classifier: {
			result: 'success',
			outputs: laneOutputs({ quality: 'true', api: 'true', e2e: 'true' }),
		},
		records: [],
	};

	const relevantSkipped = aggregateCiGate({
		...base,
		central_results: { api: 'skipped' },
	});
	assert.ok(
		relevantSkipped.failures.includes(
			'central parent api must be success (found skipped)',
		),
	);

	const inapplicableSkipped = aggregateCiGate({
		...base,
		central_results: { 'e2e-test': 'skipped' },
	});
	assert.ok(
		!inapplicableSkipped.failures.some((failure) =>
			failure.includes('central parent e2e-test'),
		),
	);
});

test('fails closed when a result artifact is missing or has incomplete step evidence', () => {
	const result = aggregateCiGate({
		run_id: 42,
		run_attempt: 1,
		classifier: { result: 'success', outputs: { quality: 'true' } },
		records: [],
	});

	assert.equal(result.ok, false);
	assert.ok(
		result.failures.some((failure) => /missing|exactly 22/i.test(failure)),
	);
	// The contract job is an upstream input of the gate exactly like the shards:
	// a run without its artifact must fail closed, not silently skip the check.
	assert.ok(result.failures.includes('missing upstream result api-contract'));
});

test('ci-lane-result records preserve the run identity and exact step set', () => {
	const result = createCiLaneResult({
		jobKey: 'front-vitest/2',
		lane: 'front',
		expectedSteps: [
			'front-vitest.checkout',
			'front-vitest.install',
			'front-vitest.vitest',
			'front-vitest.not-applicable',
		],
		mode: 'relevant',
		runId: 123,
		runAttempt: 2,
		eventSha: 'event-sha',
		stepResults: {
			'front-vitest.checkout': { outcome: 'success' },
			'front-vitest.install': { outcome: 'success' },
			'front-vitest.vitest': { outcome: 'failure', exit_code: 17 },
			'front-vitest.not-applicable': { outcome: 'skipped' },
		},
	});

	assert.equal(result.run_id, 123);
	assert.equal(result.run_attempt, 2);
	assert.deepEqual(result.job.lanes.front.expected_steps, [
		'front-vitest.checkout',
		'front-vitest.install',
		'front-vitest.vitest',
		'front-vitest.not-applicable',
	]);
	assert.equal(result.job.lanes.front.steps[2].outcome, 'failure');
	assert.equal(result.job.conclusion, 'failure');
});

test('rejects a lane artifact with an extra lane or a classifier-mismatched mode', () => {
	const result = aggregateCiGate({
		run_id: 42,
		run_attempt: 1,
		classifier: {
			result: 'success',
			outputs: {
				quality: 'false',
				front: 'false',
				api: 'false',
				e2e: 'false',
				docs: 'false',
				react: 'false',
			},
		},
		records: [
			{
				schema_version: 1,
				run_id: 42,
				run_attempt: 1,
				event_sha: 'sha',
				job: {
					key: 'audit-development',
					id: 'audit-development',
					lanes: {
						audit: {
							mode: 'relevant',
							expected_steps: [
								'audit-development.audit',
								'audit-development.not-applicable',
							],
							steps: [
								{
									id: 'audit-development.audit',
									execution: 'executed',
									outcome: 'success',
								},
								{
									id: 'audit-development.not-applicable',
									execution: 'skipped',
									outcome: 'skipped',
								},
							],
						},
						unexpected: {
							mode: 'relevant',
							expected_steps: [],
							steps: [],
						},
					},
				},
			},
		],
	});

	assert.equal(result.ok, false);
	assert.ok(
		result.failures.some((failure) =>
			/unknown lane|not applicable|sentinel/i.test(failure),
		),
	);
});

test('rejects a skipped central parent even when its artifact is otherwise valid', () => {
	const result = aggregateCiGate({
		run_id: 42,
		run_attempt: 1,
		classifier: {
			result: 'success',
			outputs: {
				quality: 'false',
				front: 'false',
				api: 'false',
				e2e: 'false',
				docs: 'false',
				react: 'false',
			},
		},
		records: [],
		central_results: { verification: 'skipped' },
	});

	assert.equal(result.ok, false);
	assert.ok(
		result.failures.some((failure) => /central parent|skipped/i.test(failure)),
	);
});

test('fails closed on a malformed primitive step record', () => {
	const failures: string[] = [];
	const record = {
		schema_version: 1,
		run_id: 42,
		run_attempt: 1,
		event_sha: 'sha',
		job: {
			key: 'front-vitest/1',
			id: 'front-vitest',
			matrix: { shard: 1 },
			lanes: { front: { expected_steps: ['step'], steps: ['bad'] } },
		},
	};

	assert.equal(validateCiLaneResult(record, 42, 1, failures), false);
	assert.ok(failures.some((failure) => /malformed/i.test(failure)));
});

test('the central gate invokes the aggregation script and has the only gate topology', () => {
	const document = parse(
		readFileSync(path.join(workflowsDirectory, 'ci.yml'), 'utf8'),
	);
	const gateSteps = document?.jobs?.gate?.steps ?? [];
	const aggregationSteps = gateSteps.filter(
		(step: { run?: unknown }) =>
			typeof step?.run === 'string' &&
			step.run.includes('check-ci-gate-aggregation.ts'),
	);
	assert.equal(aggregationSteps.length, 1);
	assert.equal(typeof aggregationSteps[0].env?.CI_CENTRAL_RESULTS, 'string');
});
