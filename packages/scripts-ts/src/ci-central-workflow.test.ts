import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { test } from 'vitest';
import { parse } from 'yaml';

import {
	CENTRAL_CI_EVENTS,
	getExpectedJobLanes,
} from './check-ci-gate-aggregation.ts';
import {
	CENTRAL_VISIBLE_CHECKS,
	findCentralCiDocumentProblems,
	findCentralCiStructureProblems,
	findRequiredContextCollisionProblems,
} from './check-ci-gate-structure.ts';
import {
	CI_CONTRACT_TEST_FILES,
	validateCiContractTestFiles,
} from './ci-contract-test-files.ts';
import type { JsonValue } from './json-value.ts';
import { repoRoot } from './repo-root.ts';

const workflowPath = path.join(repoRoot(), '.github/workflows/ci.yml');
const EXPECTED_CENTRAL_CONCURRENCY_GROUP =
	'central-ci-${{ github.event.pull_request.number || github.ref }}';

/**
 * Applies `mutate` to exactly one top-level job's block. Needed since #2260:
 * the same step condition string now appears in more than one e2e job, so a
 * bare `original.replace(condition, …)` mutates the FIRST job that carries it
 * (e2e-smoke) while the assertion names another (e2e-test).
 */
const mutateJobBlock = (
	value: string,
	jobId: string,
	mutate: (block: string) => string,
): string => {
	const start = value.indexOf(`  ${jobId}:\n`);
	assert.notEqual(start, -1, `${jobId} fixture job missing`);
	let next = value.indexOf('\n  ', start + 3);
	while (next !== -1 && value[next + 3] === ' ') {
		next = value.indexOf('\n  ', next + 1);
	}
	const end = next === -1 ? value.length : next;
	return `${value.slice(0, start)}${mutate(value.slice(start, end))}${value.slice(end)}`;
};

test('central workflow pins concurrency and API timeout contracts', async () => {
	const workflow = parse(await readFile(workflowPath, 'utf8')) as {
		concurrency?: Record<string, unknown>;
		jobs: Record<string, Record<string, unknown>>;
	};

	assert.deepEqual(workflow.concurrency, {
		group: EXPECTED_CENTRAL_CONCURRENCY_GROUP,
		'cancel-in-progress': true,
	});

	const api = workflow.jobs.api;
	assert.ok(api, 'api job must exist');
	assert.equal(api['timeout-minutes'], 30);
	const apiKeys = Object.keys(api);
	assert.equal(
		apiKeys[apiKeys.indexOf('runs-on') + 1],
		'timeout-minutes',
		'API timeout must immediately follow runs-on',
	);

	const groupFor = (context: {
		prNumber?: number;
		ref: string;
		runAttempt: number;
	}): string => `central-ci-${context.prNumber ?? context.ref}`;
	assert.equal(
		groupFor({ prNumber: 2109, ref: 'refs/pull/2109/merge', runAttempt: 1 }),
		'central-ci-2109',
	);
	assert.equal(
		groupFor({ prNumber: 2110, ref: 'refs/pull/2110/merge', runAttempt: 1 }),
		'central-ci-2110',
	);
	assert.notEqual(
		groupFor({ prNumber: 2109, ref: 'refs/pull/2109/merge', runAttempt: 1 }),
		groupFor({ prNumber: 2110, ref: 'refs/pull/2110/merge', runAttempt: 1 }),
		'PR numbers must isolate pull requests',
	);
	assert.equal(
		groupFor({
			ref: 'refs/heads/gh-readonly-queue/develop/pr-2109-abc',
			runAttempt: 1,
		}),
		'central-ci-refs/heads/gh-readonly-queue/develop/pr-2109-abc',
	);
	assert.equal(
		groupFor({ ref: 'refs/heads/develop', runAttempt: 1 }),
		'central-ci-refs/heads/develop',
	);
	assert.equal(
		groupFor({ prNumber: 2109, ref: 'refs/pull/2109/merge', runAttempt: 1 }),
		groupFor({ prNumber: 2109, ref: 'refs/pull/2109/merge', runAttempt: 2 }),
		'run_attempt must not alter the concurrency group',
	);
});

test('central workflow triggers are exactly the canonical CI events', async () => {
	const workflow = parse(await readFile(workflowPath, 'utf8')) as {
		on?: Record<string, unknown>;
	};

	assert.deepEqual(Object.keys(workflow.on ?? {}), [...CENTRAL_CI_EVENTS]);
});

test('central workflow structure rejects concurrency and API timeout mutations', async () => {
	const rootDir = await mkdtemp(
		path.join(os.tmpdir(), 'publyapp-central-policy-mutations-'),
	);
	await cp(path.join(repoRoot(), '.github'), path.join(rootDir, '.github'), {
		recursive: true,
	});
	const workflowFile = path.join(rootDir, '.github/workflows/ci.yml');
	const original = await readFile(workflowFile, 'utf8');
	const mutations: Array<[string, (value: string) => string, RegExp]> = [
		[
			'concurrency removed',
			(value) =>
				value.replace(
					`\nconcurrency:\n  group: ${EXPECTED_CENTRAL_CONCURRENCY_GROUP}\n  cancel-in-progress: true\n`,
					'\n',
				),
			/concurrency|group|cancel/i,
		],
		[
			'concurrency group changed to ref-only',
			(value) =>
				value.replace(
					EXPECTED_CENTRAL_CONCURRENCY_GROUP,
					'central-ci-${{ github.ref }}',
				),
			/concurrency|group/i,
		],
		[
			'concurrency group uses head_ref',
			(value) =>
				value.replace(
					EXPECTED_CENTRAL_CONCURRENCY_GROUP,
					'central-ci-${{ github.head_ref || github.ref }}',
				),
			/concurrency|group/i,
		],
		[
			'concurrency group uses run_id',
			(value) =>
				value.replace(
					EXPECTED_CENTRAL_CONCURRENCY_GROUP,
					'central-ci-${{ github.run_id }}',
				),
			/concurrency|group/i,
		],
		[
			'concurrency group uses run_attempt',
			(value) =>
				value.replace(
					EXPECTED_CENTRAL_CONCURRENCY_GROUP,
					'central-ci-${{ github.run_attempt }}',
				),
			/concurrency|group/i,
		],
		[
			'concurrency cancellation disabled',
			(value) =>
				value.replace('cancel-in-progress: true', 'cancel-in-progress: false'),
			/concurrency|cancel/i,
		],
		[
			'API timeout removed',
			(value) => value.replace('    timeout-minutes: 30\n', ''),
			/timeout-minutes|api/i,
		],
		[
			'API timeout changed',
			(value) =>
				value.replace('    timeout-minutes: 30', '    timeout-minutes: 29'),
			/timeout-minutes|api/i,
		],
		[
			'API timeout moved off runs-on',
			(value) =>
				value.replace(
					'    timeout-minutes: 30\n    strategy:\n      fail-fast: false\n      matrix:\n        shard: [1, 2, 3, 4, 5, 6, 7, 8]\n    permissions:',
					'    strategy:\n      fail-fast: false\n      matrix:\n        shard: [1, 2, 3, 4, 5, 6, 7, 8]\n    timeout-minutes: 30\n    permissions:',
				),
			/timeout-minutes|api/i,
		],
	];

	try {
		for (const [label, mutation, expected] of mutations) {
			const mutatedWorkflow = mutation(original);
			assert.notEqual(
				mutatedWorkflow,
				original,
				`${label} must change the fixture`,
			);
			await writeFile(workflowFile, mutatedWorkflow);
			const findings = await findCentralCiStructureProblems({ rootDir });
			assert.ok(
				findings.some((finding) => expected.test(finding)),
				`${label} should fail: ${findings.join('; ')}`,
			);
		}
	} finally {
		await rm(rootDir, { recursive: true, force: true });
	}
});

const mutateStepIf = (
	workflow: string,
	jobId: string,
	stepId: string,
	mutate: (condition: string) => string | null,
): string => {
	const jobStart = workflow.indexOf(`  ${jobId}:\n`);
	if (jobStart === -1) {
		return workflow;
	}
	const jobTail = workflow.slice(jobStart);
	const nextJobOffset = jobTail.search(/\n  \S/);
	const jobEnd =
		nextJobOffset === -1 ? workflow.length : jobStart + nextJobOffset + 1;
	const job = workflow.slice(jobStart, jobEnd);
	const stepMarker = `\n        id: ${stepId}\n`;
	const stepIdStart = job.indexOf(stepMarker);
	if (stepIdStart === -1) {
		return workflow;
	}
	const ifStart = job.indexOf('\n        if: ', stepIdStart);
	if (ifStart === -1) {
		return workflow;
	}
	const conditionStart = ifStart + '\n        if: '.length;
	const lineEnd = job.indexOf('\n', conditionStart);
	const conditionEnd = lineEnd === -1 ? job.length : lineEnd;
	const replacement = mutate(job.slice(conditionStart, conditionEnd));
	const mutatedJob =
		replacement === null
			? `${job.slice(0, ifStart)}${job.slice(conditionEnd)}`
			: `${job.slice(0, conditionStart)}${replacement}${job.slice(conditionEnd)}`;
	return `${workflow.slice(0, jobStart)}${mutatedJob}${workflow.slice(jobEnd)}`;
};

const removeStepIf = (
	workflow: string,
	jobId: string,
	stepId: string,
): string => mutateStepIf(workflow, jobId, stepId, () => null);

const e2eConditionDeletionCases = [
	['e2e-build', 'image-tag'],
	['e2e-build', 'image-root'],
	['e2e-build', 'image-fork'],
	['e2e-build', 'setup-buildx'],
	['e2e-build', 'setup-runtime'],
	['e2e-build', 'login'],
	['e2e-build', 'upload-images'],
	['e2e-test', 'install-pnpm'],
	['e2e-test', 'setup-node'],
	['e2e-test', 'login'],
	['e2e-test', 'download-images'],
	['e2e-test', 'cache-playwright'],
] as const;

test('central workflow exposes exactly the stable 34 display labels', async () => {
	const workflow = parse(await readFile(workflowPath, 'utf8'));
	const labels = Object.values(
		workflow.jobs as Record<
			string,
			{ name?: unknown; strategy?: { matrix?: { shard?: unknown[] } } }
		>,
	).flatMap((job) => {
		if (job.strategy?.matrix?.shard) {
			return job.strategy.matrix.shard.map((shard) =>
				String(job.name).replace('${{ matrix.shard }}', String(shard)),
			);
		}
		return [
			String(job.name).includes('ci-final-gate') ? 'ci-final-gate' : job.name,
		];
	});

	assert.deepEqual(labels, CENTRAL_VISIBLE_CHECKS);
});

test('central audit jobs install workspace dependencies before fixtures', async () => {
	const workflow = parse(await readFile(workflowPath, 'utf8')) as {
		jobs: Record<
			string,
			{
				steps: Array<{
					id?: unknown;
					name?: unknown;
					if?: unknown;
					'continue-on-error'?: unknown;
					run?: unknown;
					env?: Record<string, unknown>;
				}>;
			}
		>;
	};
	const expectedCondition =
		"always() && needs.classify.result == 'success' && needs.classify.outputs.quality == 'true'";

	for (const jobId of ['audit-development', 'audit-production']) {
		const job = workflow.jobs[jobId];
		assert.ok(job, `${jobId} must exist`);
		const install = job.steps.find((step) => step.id === 'install_workspace');
		const auditIndex = job.steps.findIndex((step) => step.id === 'audit');
		const installIndex = job.steps.findIndex(
			(step) => step.id === 'install_workspace',
		);
		const fixturesIndex = job.steps.findIndex((step) => step.id === 'fixtures');

		assert.ok(install, `${jobId} must install workspace dependencies`);
		assert.equal(install.name, 'Install workspace dependencies');
		assert.equal(
			install.run,
			'pnpm install --frozen-lockfile --ignore-scripts',
		);
		assert.equal(install.if, expectedCondition);
		assert.equal(install['continue-on-error'], true);
		assert.ok(auditIndex < installIndex, `${jobId} must audit before install`);
		assert.ok(
			installIndex < fixturesIndex,
			`${jobId} must install before fixtures`,
		);

		const collector = job.steps.find((step) =>
			String(step.name).includes('Collect ci-lane-result'),
		);
		assert.ok(collector?.env, `${jobId} must collect lane evidence`);
		const laneSpecs = JSON.parse(String(collector.env.CI_LANE_SPECS));
		const stepResults = JSON.parse(String(collector.env.CI_STEP_RESULTS));
		const expectedInstallId = `${jobId}.install_workspace`;
		assert.deepEqual(laneSpecs.audit, [
			`${jobId}.checkout`,
			`${jobId}.install_pnpm`,
			`${jobId}.setup_node`,
			expectedInstallId,
			`${jobId}.audit`,
			`${jobId}.fixtures`,
		]);
		assert.deepEqual(Object.keys(stepResults), laneSpecs.audit);
		assert.ok(expectedInstallId in stepResults);
	}
});

test('e2e image transports are represented as exclusive lane evidence', async () => {
	const workflow = parse(await readFile(workflowPath, 'utf8')) as {
		jobs: Record<
			string,
			{
				steps: Array<{
					id?: unknown;
					name?: unknown;
					env?: Record<string, unknown>;
					if?: unknown;
				}>;
			}
		>;
	};
	const job = workflow.jobs['e2e-build'];
	assert.ok(job);
	const collector = job.steps.find((step) =>
		String(step.name).includes('Collect ci-lane-result'),
	);
	assert.ok(collector?.env);

	const laneSpecs = JSON.parse(String(collector.env.CI_LANE_SPECS));
	const stepResults = JSON.parse(String(collector.env.CI_STEP_RESULTS));
	assert.ok(laneSpecs.e2e.includes('e2e-build.login'));
	assert.ok(laneSpecs.e2e.includes('e2e-build.upload_images'));
	assert.equal(
		stepResults['e2e-build.login'].outcome,
		'${{ steps.login.outcome }}',
	);
	assert.equal(
		stepResults['e2e-build.upload_images'].outcome,
		'${{ steps.upload-images.outcome }}',
	);

	const login = job.steps.find((step) => step.id === 'login');
	const uploadImages = job.steps.find((step) => step.id === 'upload-images');
	assert.equal(
		login?.if,
		"always() && needs.classify.result == 'success' && needs.classify.outputs.e2e == 'true' && steps.image-fork.outputs.fork != 'true'",
	);
	assert.equal(
		uploadImages?.if,
		"always() && needs.classify.result == 'success' && needs.classify.outputs.e2e == 'true' && steps.image-fork.outputs.fork == 'true' && steps.images.outcome == 'success'",
	);
});

type E2eLifecycleStep = {
	id?: unknown;
	run?: string;
	env?: Record<string, string>;
};

type E2eTestJob = {
	env?: Record<string, string>;
	steps: E2eLifecycleStep[];
};

/**
 * The evidence a `run:` line is worth since #2306: the line itself plus the
 * body of every `packages/scripts-ts/src/*.ts` script it calls. A guard that
 * only looked at the line would go green on an emptied script.
 */
const runEvidence = (run: string | undefined): string => {
	const text = String(run ?? '');
	const scripts = [
		...text.matchAll(/packages\/scripts-ts\/src\/([\w.-]+\.ts)/g),
	];

	return [
		text,
		...scripts.map((match) => {
			try {
				return readFileSync(
					path.join(repoRoot(), 'packages/scripts-ts/src', match[1] ?? ''),
					'utf8',
				);
			} catch {
				return '';
			}
		}),
	].join('\n');
};

const assertE2eImageEnvPropagation = (
	job: E2eTestJob,
	options: { composeSuffix: string; lane: 'smoke' | 'full' },
): void => {
	const baseEnv = {
		E2E_IMAGE_NS: '${{ needs.e2e-build.outputs.root }}',
		E2E_IMAGE_TAG: '${{ needs.e2e-build.outputs.tag }}',
		COMPOSE_PROJECT_NAME: `publyapp-e2e-\${{ github.run_id }}-\${{ github.run_attempt }}-${options.composeSuffix}`,
		E2E_LANE: options.lane,
	};
	const expectedEnv: Record<string, string> =
		options.lane === 'full'
			? {
					...baseEnv,
					PLAYWRIGHT_JSON_OUTPUT:
						'${{ github.workspace }}/e2e-artifacts/playwright-${{ matrix.shard }}-of-6.json',
				}
			: baseEnv;
	assert.deepEqual(
		job.env,
		expectedEnv,
		`the ${options.lane} e2e lane must expose canonical image env`,
	);

	const pull = job.steps.find((candidate) => candidate.id === 'pull-stack');
	assert.ok(pull, 'pull-stack must exist');
	assert.match(
		pull.run ?? '',
		/ci-e2e-image-trust\.ts pull/,
		'pull-stack must pull the digests the build job attested, not a mutable tag',
	);
	assert.match(
		pull.env?.E2E_IMAGE_DIGESTS ?? '',
		/needs\.e2e-build\.outputs\.digests/,
		'pull-stack must receive the verified digests',
	);

	for (const stepId of ['up-stack', 'wait-health', 'teardown']) {
		const step = job.steps.find((candidate) => candidate.id === stepId);
		assert.ok(step, `${stepId} must exist`);
		assert.match(
			runEvidence(step.run),
			/apps\/front\/docker-compose\.test\.yml/,
			`${stepId} must use the test compose file`,
		);
		for (const envName of Object.keys(expectedEnv)) {
			const localValue = step.env?.[envName];
			assert.ok(
				localValue === undefined || localValue === expectedEnv[envName],
				`${stepId} must not override ${envName} with a literal or different output`,
			);
		}
	}
};

test('both e2e lanes propagate canonical image env and their lane through the compose lifecycle', async () => {
	const workflow = parse(await readFile(workflowPath, 'utf8')) as {
		jobs: Record<string, E2eTestJob>;
	};

	assertE2eImageEnvPropagation(workflow.jobs['e2e-test'], {
		composeSuffix: '${{ matrix.shard }}',
		lane: 'full',
	});
	assertE2eImageEnvPropagation(workflow.jobs['e2e-smoke'], {
		composeSuffix: 'smoke',
		lane: 'smoke',
	});
});

test('e2e image env contract rejects missing or wrong job output bindings', async () => {
	const expectedEnv = {
		E2E_IMAGE_NS: '${{ needs.e2e-build.outputs.root }}',
		E2E_IMAGE_TAG: '${{ needs.e2e-build.outputs.tag }}',
	};
	const workflow = parse(await readFile(workflowPath, 'utf8')) as {
		jobs: Record<string, E2eTestJob>;
	};
	const job = workflow.jobs['e2e-test'];

	for (const [label, env] of [
		['missing namespace', { E2E_IMAGE_TAG: expectedEnv.E2E_IMAGE_TAG }],
		['wrong namespace output', { ...expectedEnv, E2E_IMAGE_NS: 'test' }],
		['missing tag', { E2E_IMAGE_NS: expectedEnv.E2E_IMAGE_NS }],
		['wrong tag output', { ...expectedEnv, E2E_IMAGE_TAG: 'test' }],
		[
			'missing compose project name',
			{
				E2E_IMAGE_NS: expectedEnv.E2E_IMAGE_NS,
				E2E_IMAGE_TAG: expectedEnv.E2E_IMAGE_TAG,
				E2E_LANE: 'full',
			},
		],
		[
			'wrong compose project name',
			{
				...expectedEnv,
				COMPOSE_PROJECT_NAME: 'publyapp-e2e',
				E2E_LANE: 'full',
			},
		],
		[
			'missing lane selection',
			{
				...expectedEnv,
				COMPOSE_PROJECT_NAME:
					'publyapp-e2e-${{ github.run_id }}-${{ github.run_attempt }}-${{ matrix.shard }}',
			},
		],
		[
			'full lane declared as smoke',
			{
				...expectedEnv,
				COMPOSE_PROJECT_NAME:
					'publyapp-e2e-${{ github.run_id }}-${{ github.run_attempt }}-${{ matrix.shard }}',
				E2E_LANE: 'smoke',
			},
		],
	] as const) {
		assert.throws(
			() =>
				assertE2eImageEnvPropagation(
					{ ...job, env },
					{ composeSuffix: '${{ matrix.shard }}', lane: 'full' },
				),
			/assert|canonical|image env/i,
			`${label} must be rejected`,
		);
	}
});

test('central workflow rejects mutations of exclusive transport result IDs', async () => {
	const rootDir = await mkdtemp(
		path.join(os.tmpdir(), 'publyapp-ci-e2e-transport-ids-'),
	);
	await cp(path.join(repoRoot(), '.github'), path.join(rootDir, '.github'), {
		recursive: true,
	});
	const workflowFile = path.join(rootDir, '.github/workflows/ci.yml');
	const original = await readFile(workflowFile, 'utf8');
	const mutations = [
		original.replace('"e2e-build.login"', '"e2e-build.logn"'),
		original.replace(
			'"e2e-build.upload_images":{"outcome":"${{ steps.upload-images.outcome }}"}',
			'"e2e-build.upload_image":{"outcome":"${{ steps.upload-images.outcome }}"}',
		),
	];

	try {
		for (const mutation of mutations) {
			assert.notEqual(mutation, original);
			await writeFile(workflowFile, mutation);
			const findings = await findCentralCiStructureProblems({ rootDir });
			assert.ok(
				findings.some((finding) =>
					/CI_LANE_SPECS|CI_STEP_RESULTS|artifact contract|binding/i.test(
						finding,
					),
				),
				`exclusive transport ID mutation should fail: ${findings.join('; ')}`,
			);
		}
	} finally {
		await rm(rootDir, { recursive: true, force: true });
	}
});

test('central workflow contract command names the real complete contract suite', async () => {
	const workflow = await readFile(workflowPath, 'utf8');
	const directRunner = 'node packages/scripts-ts/src/run-ci-contract-tests.ts';
	assert.match(
		workflow,
		new RegExp(`run: ${directRunner.replaceAll('/', '\\/')}`),
	);
	assert.doesNotMatch(workflow, /check-ci-gate-aggregation\.test\.ts/);
	assert.ok(CI_CONTRACT_TEST_FILES.includes('src/ci-central-workflow.test.ts'));
	assert.ok(CI_CONTRACT_TEST_FILES.includes('src/ci-gate-aggregation.test.ts'));
	assert.deepEqual(validateCiContractTestFiles(repoRoot()), []);
	assert.deepEqual(
		validateCiContractTestFiles(path.join(repoRoot(), 'missing')),
		[...CI_CONTRACT_TEST_FILES],
	);
	const justfile = await readFile(path.join(repoRoot(), 'justfile'), 'utf8');
	assert.match(justfile, new RegExp(directRunner.replaceAll('/', '\\/')));
	assert.doesNotMatch(justfile, /ci-drift:[\s\S]*pnpm test:ci-contracts/);

	const manifest = JSON.parse(
		await readFile(
			path.join(repoRoot(), 'packages/scripts-ts/src/ci-gate-manifest.json'),
			'utf8',
		),
	) as { steps: Record<string, { mirror: string | null }> };
	assert.equal(
		manifest.steps['ci.yml::guards::Test CI contracts']?.mirror,
		'just ci-drift',
	);
});

test('hosted and local contract authorities survive a zero-test package-script decoy', async () => {
	const workflow = await readFile(workflowPath, 'utf8');
	const justfile = await readFile(path.join(repoRoot(), 'justfile'), 'utf8');
	const packageJson = JSON.parse(
		await readFile(path.join(repoRoot(), 'package.json'), 'utf8'),
	) as { scripts: Record<string, string> };
	packageJson.scripts['test:ci-contracts'] =
		`node -e "console.log('decoy contract pass')"`;
	const directRunner = 'node packages/scripts-ts/src/run-ci-contract-tests.ts';
	assert.equal(validateCiContractTestFiles(repoRoot()).length, 0);
	assert.match(workflow, new RegExp(directRunner.replaceAll('/', '\\/')));
	assert.match(justfile, new RegExp(directRunner.replaceAll('/', '\\/')));
	assert.doesNotMatch(workflow, /pnpm test:ci-contracts/);
	assert.doesNotMatch(justfile, /pnpm test:ci-contracts/);
});

test('central workflow rejects every CI_STEP_RESULTS outcome edge mutation and duplicate result producer', async () => {
	const rootDir = await mkdtemp(path.join(os.tmpdir(), 'publyapp-ci-outcome-'));
	await cp(path.join(repoRoot(), '.github'), path.join(rootDir, '.github'), {
		recursive: true,
	});
	const workflowFile = path.join(rootDir, '.github/workflows/ci.yml');
	const original = await readFile(workflowFile, 'utf8');
	const mutations = [
		[
			'api suite outcome points at checkout',
			original.replace(
				'"api.suite":{"outcome":"${{ steps.suite.outcome }}"}',
				'"api.suite":{"outcome":"${{ steps.checkout.outcome }}"}',
			),
		],
		[
			'verification lint outcome points at format',
			original.replace(
				'"quality-js.lint":{"outcome":"${{ steps.lint.outcome }}"}',
				'"quality-js.lint":{"outcome":"${{ steps.format.outcome }}"}',
			),
		],
		[
			'every result uploader has exactly one producer',
			original.replace(
				'          if-no-files-found: error\n\n  quality-js:',
				'          if-no-files-found: error\n      - name: Duplicate result upload\n        if: always()\n        uses: actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0\n        with:\n          name: ci-lane-result-${{ github.run_id }}-${{ github.run_attempt }}-classify\n          path: ci-results/classify.json\n          if-no-files-found: error\n\n  verification:',
			),
		],
		[
			'result uploader overwrite contract changes',
			original.replace(
				'          if-no-files-found: error\n\n  quality-js:',
				'          if-no-files-found: error\n          overwrite: true\n\n  verification:',
			),
		],
		[
			'dynamically equivalent forged result producer is rejected',
			original.replace(
				'          if-no-files-found: error\n\n  quality-js:',
				`          if-no-files-found: error
	      - name: Forge result producer
	        if: always()
	        uses: actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0
	        with:
	          name: \${{ format('ci-lane-result-{0}-{1}-classify', github.run_id, github.run_attempt) }}
	          path: ci-results/classify.json
	          if-no-files-found: error
	          overwrite: true

  verification:`,
			),
		],
	] as const;
	try {
		for (const [label, mutation] of mutations) {
			await writeFile(workflowFile, mutation);
			const findings = await findCentralCiStructureProblems({ rootDir });
			assert.ok(
				findings.some((finding) =>
					/outcome|producer|upload|overwrite|artifact/i.test(finding),
				),
				`${label} should fail: ${findings.join('; ')}`,
			);
		}

		const outcomeBindings = [
			...original.matchAll(
				/"([^"]+)":\{"outcome":"\$\{\{ steps\.([^}]+)\.outcome \}\}"\}/g,
			),
		];
		assert.ok(
			outcomeBindings.length > 0,
			'CI_STEP_RESULTS must expose outcomes',
		);
		for (const [, key, stepId] of outcomeBindings) {
			const wrongStepId = stepId === 'checkout' ? 'classifier' : 'checkout';
			const originalBinding = `"${key}":{"outcome":"\${{ steps.${stepId}.outcome }}"}`;
			const mutation = original.replace(
				originalBinding,
				`"${key}":{"outcome":"\${{ steps.${wrongStepId}.outcome }}"}`,
			);
			assert.notEqual(
				mutation,
				original,
				`${key} mutation must change the fixture`,
			);
			await writeFile(workflowFile, mutation);
			const findings = await findCentralCiStructureProblems({ rootDir });
			assert.ok(
				findings.some((finding) =>
					/outcome|CI_STEP_RESULTS|collector/i.test(finding),
				),
				`${key} outcome edge should fail: ${findings.join('; ')}`,
			);
		}
	} finally {
		await rm(rootDir, { recursive: true, force: true });
	}
}, 30_000);

test('central workflow rejects every classifier producer, consumer, relevance, sentinel, and parent-result edge swap', async () => {
	const rootDir = await mkdtemp(path.join(os.tmpdir(), 'publyapp-ci-edges-'));
	await cp(path.join(repoRoot(), '.github'), path.join(rootDir, '.github'), {
		recursive: true,
	});
	const workflowFile = path.join(rootDir, '.github/workflows/ci.yml');
	const original = await readFile(workflowFile, 'utf8');
	const swaps = [
		[
			'quality',
			'${{ steps.classifier.outputs.front }}',
			'${{ steps.classifier.outputs.quality }}',
		],
		[
			'front',
			'${{ steps.classifier.outputs.quality }}',
			'${{ steps.classifier.outputs.front }}',
		],
		[
			'api',
			'${{ steps.classifier.outputs.front }}',
			'${{ steps.classifier.outputs.api }}',
		],
		[
			'e2e',
			'${{ steps.classifier.outputs.api }}',
			'${{ steps.classifier.outputs.e2e }}',
		],
		[
			'docs',
			'${{ steps.classifier.outputs.e2e }}',
			'${{ steps.classifier.outputs.docs }}',
		],
		[
			'react',
			'${{ steps.classifier.outputs.docs }}',
			'${{ steps.classifier.outputs.react }}',
		],
	] as const;
	try {
		for (const [name, wrong, right] of swaps) {
			const mutation = original.replace(
				`${name}: ${right}`,
				`${name}: ${wrong}`,
			);
			await writeFile(workflowFile, mutation);
			const findings = await findCentralCiStructureProblems({ rootDir });
			assert.ok(
				findings.some((finding) =>
					/classifier|output|edge|binding/i.test(finding),
				),
				`${name} producer edge should fail: ${findings.join('; ')}`,
			);
		}
		const falseConditionMutation = original.replace(
			"always() && needs.classify.result == 'success' && needs.classify.outputs.api == 'true'",
			"always() && needs.classify.result == 'success' && needs.classify.outputs.api == 'true' && false",
		);
		await writeFile(workflowFile, falseConditionMutation);
		const falseConditionFindings = await findCentralCiStructureProblems({
			rootDir,
		});
		assert.ok(
			falseConditionFindings.some((finding) =>
				/condition|classifier|output|edge|binding/i.test(finding),
			),
			`API condition appends false should fail: ${falseConditionFindings.join('; ')}`,
		);
		const apiCondition =
			"always() && needs.classify.result == 'success' && needs.classify.outputs.api == 'true'";
		const conditionMutations = [
			[
				'API condition prepends false',
				`always() && false && needs.classify.result == 'success' && needs.classify.outputs.api == 'true'`,
			],
			['API condition appends true', `${apiCondition} || true`],
			[
				'API condition duplicates classifier result',
				`${apiCondition} && needs.classify.result == 'success'`,
			],
			[
				'API condition reorders semantic sources',
				"always() && needs.classify.outputs.api == 'true' && needs.classify.result == 'success'",
			],
			[
				'API condition uses dynamic expression',
				"always() && needs.classify.result == 'success' && needs.classify.outputs.api == '${{ matrix.api }}'",
			],
		] as const;
		for (const [label, replacement] of conditionMutations) {
			await writeFile(
				workflowFile,
				original.replace(apiCondition, replacement),
			);
			const findings = await findCentralCiStructureProblems({ rootDir });
			assert.ok(
				findings.some((finding) =>
					/condition|classifier|output|edge|binding/i.test(finding),
				),
				`${label} should fail: ${findings.join('; ')}`,
			);
		}

		const collectorSwap = original.replace(
			'CI_CLASSIFIER_OUTPUTS: \'{"api":"${{ needs.classify.outputs.api }}"}\'',
			'CI_CLASSIFIER_OUTPUTS: \'{"api":"${{ needs.classify.outputs.front }}"}\'',
		);
		await writeFile(workflowFile, collectorSwap);
		assert.ok(
			(await findCentralCiStructureProblems({ rootDir })).some((finding) =>
				/classifier|output|binding/i.test(finding),
			),
		);

		const parentSwap = original.replace(
			'"api":"${{ needs.api.result }}"',
			'"api":"${{ needs.front-vitest.result }}"',
		);
		await writeFile(workflowFile, parentSwap);
		assert.ok(
			(await findCentralCiStructureProblems({ rootDir })).some((finding) =>
				/parent|central|result|binding/i.test(finding),
			),
		);

		const contractRemovedFromGate = original.replace(
			'        api-contract,\n        front-vitest,',
			'        front-vitest,',
		);
		assert.notEqual(contractRemovedFromGate, original);
		await writeFile(workflowFile, contractRemovedFromGate);
		assert.ok(
			(await findCentralCiStructureProblems({ rootDir })).some((finding) =>
				/gate\.needs|central upstream graph/i.test(finding),
			),
			'the API contract job must be a required input of the final gate',
		);

		const buildRemovedFromGate = original.replace(
			'        api-build,\n        api-contract,',
			'        api-contract,',
		);
		assert.notEqual(buildRemovedFromGate, original);
		await writeFile(workflowFile, buildRemovedFromGate);
		assert.ok(
			(await findCentralCiStructureProblems({ rootDir })).some((finding) =>
				/gate\.needs|central upstream graph/i.test(finding),
			),
			'the API build job must be a required input of the final gate',
		);

		const relevanceSwap = original.replace(
			"needs.classify.outputs.api == 'true'",
			"needs.classify.outputs.front == 'true'",
		);
		await writeFile(workflowFile, relevanceSwap);
		assert.ok(
			(await findCentralCiStructureProblems({ rootDir })).some((finding) =>
				/relevance|classifier|consumer|consume|binding|needs\.classify/i.test(
					finding,
				),
			),
		);

		// Parsed from the YAML document rather than regexed out of the raw text:
		// an event-scoped classifier boolean (#2260) carries its own quoted
		// string literals, which YAML escapes as doubled single quotes inside
		// the single-quoted scalar. The raw form is rebuilt for the text
		// mutation below with the same escaping, so the mutation still lands.
		const parsedWorkflow = parse(original) as {
			jobs: Record<
				string,
				{
					env?: Record<string, unknown>;
					steps?: Array<{ env?: Record<string, unknown> }>;
				}
			>;
		};
		const classifierConsumers = Object.entries(parsedWorkflow.jobs).flatMap(
			([jobId, job]) => {
				const raws = [
					job.env?.CI_CLASSIFIER_OUTPUTS,
					...(job.steps ?? []).map((step) => step.env?.CI_CLASSIFIER_OUTPUTS),
				];
				return raws.flatMap((raw) =>
					typeof raw === 'string'
						? [{ jobId, values: JSON.parse(raw) as Record<string, string> }]
						: [],
				);
			},
		);
		assert.ok(
			classifierConsumers.length > 0,
			'classifier consumers must be present',
		);
		for (const { jobId, values } of classifierConsumers) {
			for (const [key, value] of Object.entries(values)) {
				const replacementValue = [
					...Object.values(values),
					'${{ needs.classify.outputs.quality }}',
					'${{ needs.classify.outputs.front }}',
					'${{ needs.classify.outputs.api }}',
					'${{ needs.classify.outputs.e2e }}',
					'${{ needs.classify.outputs.docs }}',
					'${{ needs.classify.outputs.react }}',
				].find((candidateValue) => candidateValue !== value);
				assert.ok(
					replacementValue,
					`classifier input ${key} needs a swap target`,
				);
				const rawToken = (candidate: string): string =>
					JSON.stringify(candidate).replaceAll("'", "''");
				const mutation = mutateJobBlock(original, jobId, (block) =>
					block.replace(
						`"${key}":${rawToken(value)}`,
						`"${key}":${rawToken(replacementValue)}`,
					),
				);
				assert.notEqual(
					mutation,
					original,
					`${jobId} ${key} classifier input mutation must change the fixture`,
				);
				await writeFile(workflowFile, mutation);
				const findings = await findCentralCiStructureProblems({ rootDir });
				assert.ok(
					findings.some((finding) =>
						/classifier|output|binding|CI_CLASSIFIER_OUTPUTS/i.test(finding),
					),
					`${key} classifier input should fail: ${findings.join('; ')}`,
				);
			}
		}

		// The six-lane JSON must stay at the gate job level: a step-level copy
		// would let the aggregate step and the certification step disagree.
		const gateStepCopy = mutateJobBlock(original, 'gate', (block) =>
			block.replace(
				'          GITHUB_SHA: ${{ github.sha }}\n        run: node packages/scripts-ts/src/ci-develop-push-certification.ts --verify',
				`          GITHUB_SHA: \${{ github.sha }}\n          CI_CLASSIFIER_OUTPUTS: '{"quality":"true"}'\n        run: node packages/scripts-ts/src/ci-develop-push-certification.ts --verify`,
			),
		);
		assert.notEqual(gateStepCopy, original);
		await writeFile(workflowFile, gateStepCopy);
		assert.ok(
			(await findCentralCiStructureProblems({ rootDir })).some((finding) =>
				/job level only|step level|CI_CLASSIFIER_OUTPUTS/i.test(finding),
			),
			'a step-level CI_CLASSIFIER_OUTPUTS copy must fail',
		);

		const parentLine = original
			.split('\n')
			.find((line) => line.includes('CI_CENTRAL_RESULTS:'));
		assert.ok(parentLine, 'parent result mapping must be present');
		const parentJson = parentLine.match(/CI_CENTRAL_RESULTS: '([^']+)'/)?.[1];
		assert.ok(parentJson, 'parent result mapping must contain JSON');
		const parentEntries = Object.entries(
			JSON.parse(parentJson) as Record<string, string>,
		);
		for (const [key, value] of parentEntries) {
			const replacementValue = parentEntries.find(
				([candidate]) => candidate !== key,
			)?.[1];
			assert.ok(replacementValue, `parent result ${key} needs a swap target`);
			const mutation = original.replace(
				`"${key}":"${value}"`,
				`"${key}":"${replacementValue}"`,
			);
			assert.notEqual(
				mutation,
				original,
				`${key} parent result mutation must change the fixture`,
			);
			await writeFile(workflowFile, mutation);
			const findings = await findCentralCiStructureProblems({ rootDir });
			assert.ok(
				findings.some((finding) =>
					/parent|central|result|binding/i.test(finding),
				),
				`${key} parent result should fail: ${findings.join('; ')}`,
			);
		}

		const classifierLanes = ['quality', 'front', 'api', 'e2e', 'docs', 'react'];
		const classifierEdges = [
			...classifierLanes.map((lane) => [lane, 'true'] as const),
			// Only the multi-lane jobs keep a sentinel, so only their lanes still
			// carry a `== 'false'` predicate: a single-lane job is skipped on
			// exactly that condition and has no reachable not-applicable step.
			...['quality', 'docs', 'react'].map((lane) => [lane, 'false'] as const),
		];
		for (const [lane, value] of classifierEdges) {
			const expected = `needs.classify.outputs.${lane} == '${value}'`;
			const replacementLane = classifierLanes.find(
				(candidate) => candidate !== lane,
			);
			assert.ok(replacementLane);
			const mutation = original.replace(
				expected,
				`needs.classify.outputs.${replacementLane} == '${value}'`,
			);
			assert.notEqual(
				mutation,
				original,
				`${lane} ${value} relevance mutation must change the fixture`,
			);
			await writeFile(workflowFile, mutation);
			const findings = await findCentralCiStructureProblems({ rootDir });
			assert.ok(
				findings.some((finding) =>
					/relevance|classifier|consumer|consume|binding|needs\.classify/i.test(
						finding,
					),
				),
				`${lane} ${value} classifier edge should fail: ${findings.join('; ')}`,
			);
		}
	} finally {
		await rm(rootDir, { recursive: true, force: true });
	}
});

// Every mutation is applied to the parsed workflow and checked with
// findCentralCiDocumentProblems: parsing the 120 KB YAML 810 times cost ~18 ms
// each and was most of the time. The text -> document path is still covered by
// every other test in this file, which go through findCentralCiStructureProblems.
type CentralWorkflowDocument = Parameters<
	typeof findCentralCiDocumentProblems
>[0]['document'];

test('central workflow rejects six mutations for every one of its 135 classifier conditions', async () => {
	const original = await readFile(workflowPath, 'utf8');
	const workflow = parse(original) as {
		jobs: Record<string, { steps?: Array<{ id: string; if?: string }> }>;
	};
	const classifierTrueSteps = Object.entries(workflow.jobs).flatMap(
		([jobId, job]) =>
			(job.steps ?? [])
				.filter(
					(step) =>
						typeof step.if === 'string' &&
						/needs\.classify\.outputs\.\w+ == 'true'/.test(step.if),
				)
				.map((step) => ({ jobId, stepId: step.id })),
	);
	assert.equal(classifierTrueSteps.length, 135);
	assert.equal(
		new Set(
			classifierTrueSteps.map(({ jobId, stepId }) => `${jobId}/${stepId}`),
		).size,
		135,
	);
	assert.deepEqual(
		classifierTrueSteps
			.filter(
				({ jobId, stepId }) =>
					['audit', 'fixtures', 'login'].includes(stepId) ||
					(stepId === 'install_workspace' && jobId.startsWith('audit-')),
			)
			.map(({ jobId, stepId }) => `${jobId}/${stepId}`),
		[
			'audit-development/audit',
			'audit-development/install_workspace',
			'audit-development/fixtures',
			'audit-production/audit',
			'audit-production/install_workspace',
			'audit-production/fixtures',
			'e2e-build/login',
			'e2e-smoke/login',
			'e2e-test/login',
		],
	);

	const conditionMutationFamilies = [
		['delete condition', () => null],
		['append false', (condition: string) => `${condition} && false`],
		['append true', (condition: string) => `${condition} || true`],
		[
			'duplicate classifier result',
			(condition: string) =>
				`${condition} && needs.classify.result == 'success'`,
		],
		[
			'swap classifier lane',
			(condition: string) => {
				const lane = condition.match(
					/needs\.classify\.outputs\.(\w+) == 'true'/,
				)?.[1];
				const replacement = lane === 'quality' ? 'front' : 'quality';
				return condition.replace(
					/needs\.classify\.outputs\.\w+ == 'true'/,
					`needs.classify.outputs.${replacement} == 'true'`,
				);
			},
		],
		[
			'change classifier truth',
			(condition: string) => condition.replace(" == 'true'", " == 'false'"),
		],
	] as const;

	const withStepIf = (
		jobId: string,
		stepId: string,
		condition: string | null,
	): CentralWorkflowDocument => ({
		...workflow,
		jobs: {
			...workflow.jobs,
			[jobId]: {
				...workflow.jobs[jobId],
				steps: (workflow.jobs[jobId]?.steps ?? []).map((step) => {
					if (step.id !== stepId) {
						return step;
					}
					const { if: _removed, ...rest } = step;
					return condition === null ? rest : { ...rest, if: condition };
				}),
			},
		},
	});

	const mutatedWorkflows = new Set<string>();
	let rejected = 0;
	for (const [family, mutate] of conditionMutationFamilies) {
		for (const { jobId, stepId } of classifierTrueSteps) {
			const step = workflow.jobs[jobId]?.steps?.find(
				(candidate) => candidate.id === stepId,
			);
			const condition = step?.if ?? '';
			const mutated = mutate(condition);
			assert.notEqual(
				mutated,
				condition,
				`${family} ${jobId}/${stepId} mutation must change the fixture`,
			);
			mutatedWorkflows.add(`${jobId}/${stepId}/${String(mutated)}`);
			const findings = findCentralCiDocumentProblems({
				document: withStepIf(jobId, stepId, mutated),
				rootDir: repoRoot(),
			});
			assert.ok(
				findings.some(
					(finding) =>
						finding.includes(jobId) &&
						/condition|classifier|edge|binding/i.test(finding),
				),
				`${family} ${jobId}/${stepId} condition mutation should fail: ${findings.join('; ')}`,
			);
			rejected += 1;
		}
	}
	assert.equal(mutatedWorkflows.size, 810);
	assert.equal(rejected, 810);
});

test('central workflow rejects deletion of each exact E2E classifier condition', async () => {
	const rootDir = await mkdtemp(
		path.join(os.tmpdir(), 'publyapp-e2e-condition-delete-'),
	);
	await cp(path.join(repoRoot(), '.github'), path.join(rootDir, '.github'), {
		recursive: true,
	});
	const workflowFile = path.join(rootDir, '.github/workflows/ci.yml');
	const original = await readFile(workflowFile, 'utf8');

	try {
		let rejected = 0;
		for (const [jobId, stepId] of e2eConditionDeletionCases) {
			const mutation = removeStepIf(original, jobId, stepId);
			assert.notEqual(
				mutation,
				original,
				`${jobId}/${stepId} mutation must change the fixture`,
			);
			await writeFile(workflowFile, mutation);
			const findings = await findCentralCiStructureProblems({ rootDir });
			assert.ok(
				findings.some((finding) =>
					/condition|classifier|edge|binding/i.test(finding),
				),
				`${jobId}/${stepId} condition deletion should fail: ${findings.join('; ')}`,
			);
			rejected += 1;
		}
		assert.equal(rejected, 12);
	} finally {
		await rm(rootDir, { recursive: true, force: true });
	}
});

test('central workflow rejects scalar and list extra matrix axes on both matrix jobs', async () => {
	const rootDir = await mkdtemp(path.join(os.tmpdir(), 'publyapp-ci-matrix-'));
	await cp(path.join(repoRoot(), '.github'), path.join(rootDir, '.github'), {
		recursive: true,
	});
	const workflowFile = path.join(rootDir, '.github/workflows/ci.yml');
	const original = await readFile(workflowFile, 'utf8');
	try {
		for (const jobId of ['front-vitest', 'e2e-test']) {
			const start = original.indexOf(`  ${jobId}:\n`);
			assert.notEqual(start, -1, `${jobId} fixture job missing`);
			let end = original.indexOf('\n  ', start + 3);
			while (end !== -1 && original[end + 3] === ' ') {
				end = original.indexOf('\n  ', end + 1);
			}
			const block = original.slice(start, end === -1 ? original.length : end);
			for (const axis of [
				'os: [ubuntu-latest, macos-latest]',
				'os: ubuntu-latest',
			]) {
				await writeFile(
					workflowFile,
					`${original.slice(0, start)}${block.replace(
						'matrix:\n        shard:',
						`matrix:\n        ${axis}\n        shard:`,
					)}${original.slice(end === -1 ? original.length : end)}`,
				);
				const findings = await findCentralCiStructureProblems({ rootDir });
				assert.ok(
					findings.some((finding) => /matrix|axis|exact/i.test(finding)),
					`${jobId} ${axis} should fail: ${findings.join('; ')}`,
				);
			}
		}
	} finally {
		await rm(rootDir, { recursive: true, force: true });
	}
});

test('central workflow structure rejects topology mutations', async () => {
	const rootDir = await mkdtemp(path.join(os.tmpdir(), 'publyapp-central-ci-'));
	await cp(path.join(repoRoot(), '.github'), path.join(rootDir, '.github'), {
		recursive: true,
	});
	const original = await readFile(
		path.join(rootDir, '.github/workflows/ci.yml'),
		'utf8',
	);

	const mutations: Array<[string, (value: string) => string, RegExp]> = [
		[
			'front shard omitted',
			(value: string) =>
				value.replace(
					/(front-vitest:[\s\S]*?)shard: \[1, 2, 3, 4\]/,
					'$1shard: [1, 2, 3]',
				),
			/front-vitest.*shard/i,
		],
		[
			'matrix include added',
			(value: string) =>
				value.replace(
					'fail-fast: false',
					'fail-fast: false\n      include: []',
				),
			/include/i,
		],
		[
			'gate disconnected',
			(value: string) =>
				value.replace(
					'        classify,\n        quality-js,',
					'        quality-js,\n        quality-js,',
				),
			/needs/i,
		],
		[
			'sentinel removed',
			(value: string) =>
				value.replaceAll('CI lane not applicable', 'lane omitted'),
			/sentinel/i,
		],
	];

	try {
		for (const [label, mutation, expected] of mutations) {
			await writeFile(
				path.join(rootDir, '.github/workflows/ci.yml'),
				mutation(original),
			);
			const findings = await findCentralCiStructureProblems({ rootDir });
			assert.ok(
				findings.some((finding) => expected.test(finding)),
				`${label} should fail: ${findings.join('; ')}`,
			);
		}
	} finally {
		await rm(rootDir, { recursive: true, force: true });
	}
});

test('central workflow rejects the complete ratified topology mutation matrix', async () => {
	const rootDir = await mkdtemp(
		path.join(os.tmpdir(), 'publyapp-central-matrix-'),
	);
	await cp(path.join(repoRoot(), '.github'), path.join(rootDir, '.github'), {
		recursive: true,
	});
	const workflowFile = path.join(rootDir, '.github/workflows/ci.yml');
	const original = await readFile(workflowFile, 'utf8');
	const jobBlock =
		(jobId: string, mutate: (block: string) => string) => (value: string) =>
			mutateJobBlock(value, jobId, mutate);
	const mutations: Array<[string, (value: string) => string, RegExp]> = [
		[
			'front shard omitted',
			(value) => value.replace('shard: [1, 2, 3, 4]', 'shard: [1, 2, 3]'),
			/shard axis|expanded display/i,
		],
		[
			'e2e shard omitted',
			(value) => {
				const marker = '  e2e-test:';
				const start = value.indexOf(marker);
				const suffix = value
					.slice(start)
					.replace('shard: [1, 2, 3, 4, 5, 6]', 'shard: [1, 2, 3, 4, 5]');
				return `${value.slice(0, start)}${suffix}`;
			},
			/shard axis|expanded display/i,
		],
		[
			'e2e smoke lane removed from the merge-queue gate',
			jobBlock('gate', (block) => block.replace('        e2e-smoke,\n', '')),
			/needs/i,
		],
		[
			'sentinel step injected into a single-lane job',
			jobBlock('api', (block) =>
				block.replace(
					'    steps:\n',
					"    steps:\n      - name: CI lane not applicable (api)\n        id: api-sentinel\n        if: always()\n        run: echo 'api suite is not applicable'\n",
				),
			),
			/sentinel can never run/i,
		],
		[
			'matrix exclude added',
			(value) =>
				value.replace(
					'fail-fast: false\n      matrix:',
					'fail-fast: false\n      exclude: []\n      matrix:',
				),
			/include\/exclude|matrix/i,
		],
		[
			'fail-fast widened',
			(value) => value.replace('fail-fast: false', 'fail-fast: true'),
			/fail-fast/i,
		],
		[
			'front matrix needs changed',
			jobBlock('front-vitest', (block) =>
				block.replace('needs: classify', 'needs: quality-js'),
			),
			/needs|front-vitest/i,
		],
		[
			'e2e matrix needs changed',
			(value) =>
				value.replace('needs: [classify, e2e-build]', 'needs: [classify]'),
			/needs|e2e-test/i,
		],
		[
			'job-level relevance condition widened',
			jobBlock('front-vitest', (block) =>
				block.replace(
					"if: always() && needs.classify.result == 'success' && needs.classify.outputs.front == 'true'",
					'if: always()',
				),
			),
			/job-level relevance|front-vitest/i,
		],
		[
			'event-scoped job gate dropped',
			jobBlock('e2e-test', (block) =>
				block.replace(
					"if: always() && github.event_name == 'merge_group' && needs.classify.result == 'success' && needs.classify.outputs.e2e == 'true'",
					"if: always() && needs.classify.result == 'success' && needs.classify.outputs.e2e == 'true'",
				),
			),
			/job-level relevance|e2e-test/i,
		],
		[
			'always-applicable guards job skipped by a classifier',
			jobBlock('guards', (block) =>
				block.replace(
					'    if: always()\n',
					"    if: always() && needs.classify.result == 'success' && needs.classify.outputs.quality == 'true'\n",
				),
			),
			/job-level relevance|guards/i,
		],
		[
			'forced skip added',
			(value) =>
				value.replace(
					"if: always() && needs.classify.result == 'success' && needs.classify.outputs.quality == 'true'",
					'if: false',
				),
			/always|tolerated|independent/i,
		],
		[
			'final reducer tolerated',
			(value) =>
				value.replace(
					'        run: node packages/scripts-ts/src/check-ci-gate-aggregation.ts ci-results',
					'        continue-on-error: true\n        run: node packages/scripts-ts/src/check-ci-gate-aggregation.ts ci-results',
				),
			/reducer|continue-on-error/i,
		],
		[
			'whole artifact merge enabled',
			(value) =>
				value.replace(
					'          path: ci-results\n',
					'          path: ci-results\n          merge-multiple: true\n',
				),
			/merge-multiple|container/i,
		],
		[
			'gate renamed',
			(value) => value.replace("'ci-final-gate'", "'renamed-gate'"),
			/display-name|name/i,
		],
	];

	try {
		for (const [label, mutation, expected] of mutations) {
			await writeFile(workflowFile, mutation(original));
			const findings = await findCentralCiStructureProblems({ rootDir });
			assert.ok(
				findings.some((finding) => expected.test(finding)),
				`${label} should fail: ${findings.join('; ')}`,
			);
		}

		for (const jobId of [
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
			'api',
			'api-contract',
			'front-vitest',
			'e2e-build',
			'e2e-smoke',
			'e2e-test',
			'e2e-cleanup',
			'gate',
		]) {
			await writeFile(
				workflowFile,
				jobBlock(jobId, (block) =>
					block.replace('contents: read', 'contents: write'),
				)(original),
			);
			const findings = await findCentralCiStructureProblems({ rootDir });
			assert.ok(
				findings.some((finding) => /permissions/i.test(finding)),
				`${jobId} permission mutation should fail: ${findings.join('; ')}`,
			);
		}

		await writeFile(
			path.join(rootDir, '.github/workflows/forged.yml'),
			'name: forged\non:\n  pull_request:\njobs:\n  forged:\n    name: ci-final-gate\n    runs-on: ubuntu-latest\n    steps:\n      - run: true\n',
		);
		const collisionFindings = await findRequiredContextCollisionProblems({
			rootDir,
		});
		assert.ok(
			collisionFindings.some((finding) =>
				/reserved check name|ci-final-gate/i.test(finding),
			),
			`second producer should fail: ${collisionFindings.join('; ')}`,
		);
	} finally {
		await rm(rootDir, { recursive: true, force: true });
	}
});

test('central workflow pins the artifact contract and report-all working directory', async () => {
	const findings = await findCentralCiStructureProblems({
		rootDir: repoRoot(),
	});
	assert.deepEqual(findings, []);

	const workflow = await readFile(workflowPath, 'utf8');
	const rootDir = await mkdtemp(
		path.join(os.tmpdir(), 'publyapp-central-contract-'),
	);
	await cp(path.join(repoRoot(), '.github'), path.join(rootDir, '.github'), {
		recursive: true,
	});
	const brokenLaneContract = workflow.replace(
		'front-vitest.trusted_postinstall","front-vitest.prepare_hooks"',
		'front-vitest.vitest"',
	);
	await writeFile(
		path.join(rootDir, '.github/workflows/ci.yml'),
		brokenLaneContract,
	);
	try {
		const mutatedFindings = await findCentralCiStructureProblems({ rootDir });
		assert.ok(
			mutatedFindings.some((finding) => /artifact contract/i.test(finding)),
		);
	} finally {
		await rm(rootDir, { recursive: true, force: true });
	}
});

test('central structure rejects independent-check and artifact mutations', async () => {
	const rootDir = await mkdtemp(
		path.join(os.tmpdir(), 'publyapp-central-mutations-'),
	);
	await cp(path.join(repoRoot(), '.github'), path.join(rootDir, '.github'), {
		recursive: true,
	});
	const original = await readFile(
		path.join(rootDir, '.github/workflows/ci.yml'),
		'utf8',
	);

	const mutations: Array<[string, (value: string) => string, RegExp]> = [
		[
			'independent quality check loses always',
			(value) =>
				value.replace(
					"if: always() && needs.classify.result == 'success' && needs.classify.outputs.quality == 'true'",
					"if: needs.classify.result == 'success' && needs.classify.outputs.quality == 'true'",
				),
			/always|independent|quality/i,
		],
		[
			'result artifact is renamed',
			(value) =>
				value.replace(
					'path: ci-results/api-${{ matrix.shard }}.json',
					'path: ci-results/renamed.json',
				),
			/artifact.*(path|filename)|api\.json/i,
		],
		[
			'front report upload is removed',
			(value) =>
				value.replace(
					'name: Upload Playwright report',
					'name: Upload unrelated report',
				),
			/Playwright.*report|failure report/i,
		],
	];

	try {
		for (const [label, mutation, expected] of mutations) {
			await writeFile(
				path.join(rootDir, '.github/workflows/ci.yml'),
				mutation(original),
			);
			const findings = await findCentralCiStructureProblems({ rootDir });
			assert.ok(
				findings.some((finding) => expected.test(finding)),
				`${label} should fail: ${findings.join('; ')}`,
			);
		}
	} finally {
		await rm(rootDir, { recursive: true, force: true });
	}
});

test('central structure rejects provenance, dataflow, and collector mutations', async () => {
	const rootDir = await mkdtemp(
		path.join(os.tmpdir(), 'publyapp-central-contract-matrix-'),
	);
	await cp(path.join(repoRoot(), '.github'), path.join(rootDir, '.github'), {
		recursive: true,
	});
	const original = await readFile(
		path.join(rootDir, '.github/workflows/ci.yml'),
		'utf8',
	);

	const mutations: Array<[string, (value: string) => string, RegExp]> = [
		[
			'unsupported trigger added',
			(value) =>
				value.replace(
					'  merge_group:\n  push:',
					'  merge_group:\n  workflow_dispatch:\n  push:',
				),
			/triggers must be exactly/i,
		],
		[
			'least-privilege permission widened',
			(value) => value.replace('      issues: read\n', '      issues: write\n'),
			/exact job permissions/i,
		],
		[
			'base classifier ABI marker changed',
			(value) =>
				value.replace(
					'CI_CLASSIFIER_ABI_VERSION = 2',
					'CI_CLASSIFIER_ABI_VERSION = 3',
				),
			/classifier ABI/i,
		],
		[
			'base classifier loses lanes argument',
			(value) =>
				value.replace('node "$classifier" --lanes', 'node "$classifier"'),
			/classifier ABI/i,
		],
		[
			'classifier failure can run a sentinel',
			(value) =>
				value.replace(
					"needs.classify.result == 'success' && needs.classify.outputs.quality == 'false'",
					"needs.classify.outputs.quality == 'false'",
				),
			/classifier failure/i,
		],
		[
			'React Doctor base is not verified',
			(value) =>
				value.replace(
					'git rev-parse --verify "$diff_base^{commit}" >/dev/null',
					'git rev-parse "$diff_base" >/dev/null',
				),
			/React Doctor base resolution/i,
		],
		[
			'result artifact allows missing file',
			(value) =>
				value.replace(
					'path: ci-results/api-${{ matrix.shard }}.json\n          if-no-files-found: error',
					'path: ci-results/api-${{ matrix.shard }}.json\n          if-no-files-found: ignore',
				),
			/artifact.*contract/i,
		],
		[
			'collector loses always',
			(value) =>
				value.replace(
					'      - name: Collect ci-lane-result\n        if: always()\n        env:\n          CI_JOB_KEY: quality-js',
					'      - name: Collect ci-lane-result\n        if: failure()\n        env:\n          CI_JOB_KEY: quality-js',
				),
			/always.*collector/i,
		],
		[
			'workflow step disappears while contract remains',
			(value) =>
				value.replace(
					"      - name: Check action versions\n        id: action_versions\n        if: always() && needs.classify.result == 'success' && needs.classify.outputs.quality == 'true'\n        continue-on-error: true\n        run: node packages/scripts-ts/src/check-actions-pinned.ts\n",
					'',
				),
			/not bound to the collector|CI_STEP_RESULTS|artifact contract/i,
		],
		[
			'workflow step outcome key disappears',
			(value) =>
				value.replace(
					',"guards.action_versions":{"outcome":"${{ steps.action_versions.outcome }}"}',
					'',
				),
			/CI_STEP_RESULTS/i,
		],
		[
			'linked issue reads webhook body',
			(value) =>
				value.replace(
					'PR_BODY="$(jq -r \'.pr.body\' "$CI_LIVE_PR_RECORD_PATH")"',
					'PR_BODY="${{ github.event.pull_request.body }}"',
				),
			/live PR record|canonical/i,
		],
		[
			'front report runner is replaced',
			(value) =>
				value.replace(
					'run: node scripts/run-guarded.ts scripts/ci/run-non-vitest-report-all.ts',
					'run: pnpm test:ci-non-vitest',
				),
			/report-all runner/i,
		],
	];

	try {
		for (const [label, mutation, expected] of mutations) {
			await writeFile(
				path.join(rootDir, '.github/workflows/ci.yml'),
				mutation(original),
			);
			const findings = await findCentralCiStructureProblems({ rootDir });
			assert.ok(
				findings.some((finding) => expected.test(finding)),
				`${label} should fail: ${findings.join('; ')}`,
			);
		}
	} finally {
		await rm(rootDir, { recursive: true, force: true });
	}
});

test('central workflow owns the predecessor evidence as unconditional, named checks', async () => {
	const workflow = parse(await readFile(workflowPath, 'utf8')) as {
		jobs: Record<string, { steps?: Array<Record<string, unknown>> }>;
	};
	// The serial `verification` job is gone; its evidence now lives across the
	// parallel jobs, so the check spans them instead of one job.
	const split = [
		'quality-js',
		'quality-dotnet',
		'guards',
		'docs-react',
		'front-build',
		'front-guards',
		'front-quality',
	];
	const verification = split.flatMap(
		(jobId) => workflow.jobs[jobId]?.steps ?? [],
	);
	const stepNames = verification.map((step) => String(step.name));

	for (const name of [
		'Check no ignored tracked files',
		'Check no dockerignore shadow files',
		'Check action SHA bindings',
		'Check deploy environment documentation',
		'Run analyzer tests',
	]) {
		assert.ok(
			stepNames.includes(name),
			`central verification must own ${name}`,
		);
	}

	// The dependency-health contract was folded into the batched guard suite;
	// its invocation must still be present there, not lost with its old step.
	const guardSuite = workflow.jobs.guards.steps?.find(
		(candidate) => candidate.name === 'Test CI guard suite',
	);
	assert.match(
		String(guardSuite?.run),
		/src\/dependency-health-pin-location\.test\.ts/,
		'central guard battery must still run the dependency-health contract',
	);

	for (const step of verification.filter((candidate) =>
		[
			'Check no ignored tracked files',
			'Check no dockerignore shadow files',
		].includes(String(candidate.name)),
	)) {
		assert.equal(
			step.if,
			'always()',
			`${String(step.name)} must be unconditional`,
		);
	}
});

test('build-output consumers run in front-build, never in the dist-less front-guards job', async () => {
	const workflow = parse(await readFile(workflowPath, 'utf8')) as {
		jobs: Record<
			string,
			{
				steps?: Array<{ name?: unknown; run?: unknown; if?: unknown }>;
			}
		>;
	};
	const frontPackage = JSON.parse(
		await readFile(path.join(repoRoot(), 'apps/front/package.json'), 'utf8'),
	) as { ciNonVitestCommandInventory: string[][] };
	// `pnpm <script>` entries expose the script as their second word; the two
	// `node …` entries expose a file path and can never match a script name.
	const inventoryScripts = new Set(
		frontPackage.ciNonVitestCommandInventory
			.filter((argv) => argv[0] === 'pnpm')
			.map((argv) => argv[1]),
	);

	// Both commands read apps/front/dist. The split kept them out of the
	// non-Vitest inventory (front-guards never builds), so they can only be
	// green in front-build, after `Build front`.
	const consumers = [
		['pnpm --filter front check:react-compiler', 'check:react-compiler'],
		[
			'pnpm --filter front test:runtime-env-startup',
			'test:runtime-env-startup',
		],
	];
	const buildSteps = workflow.jobs['front-build']?.steps ?? [];
	const buildRunCommands = buildSteps
		.filter((step) => typeof step.run === 'string')
		.map((step) => String(step.run));
	const buildIndex = buildRunCommands.indexOf('pnpm --filter front build');
	assert.notEqual(buildIndex, -1, 'front-build must still build the app');

	for (const [command, script] of consumers) {
		const index = buildRunCommands.indexOf(command);
		assert.notEqual(index, -1, `front-build must run ${command}`);
		assert.ok(index > buildIndex, `${command} must run after Build front`);
		const otherJobs = Object.entries(workflow.jobs).filter(
			([jobId]) => jobId !== 'front-build',
		);
		for (const [jobId, job] of otherJobs) {
			const runs = (job.steps ?? [])
				.filter((step) => typeof step.run === 'string')
				.map((step) => String(step.run));
			assert.ok(
				!runs.includes(command),
				`${command} must not run in ${jobId}: that job has no dist`,
			);
		}
		assert.ok(
			!inventoryScripts.has(script),
			`${script} must not be in the non-Vitest inventory`,
		);
	}
});

test('central workflow pins full-history React Doctor resolution and all E2E evidence', async () => {
	const workflow = await readFile(workflowPath, 'utf8');
	// #2306: the resolution and the shard-2/health evidence live in the scripts
	// the steps call, so the evidence is the workflow PLUS those script bodies.
	const evidence = `${workflow}\n${runEvidence(workflow)}`;
	assert.match(workflow, /fetch-depth: 0/);
	assert.match(workflow, /CI_REACT_DOCTOR_BASE/);
	assert.match(evidence, /rev-parse/);
	assert.match(evidence, /--verify/);
	assert.match(evidence, /chromium-hermetic-source/);
	assert.match(evidence, /drawer-contrast/);
	assert.match(workflow, /Upload Playwright report/);
	assert.match(workflow, /docker compose .* down -v/);
	assert.match(
		evidence,
		/front api request-counter traefik toxiproxy postgres/,
	);
	assert.match(workflow, /GITHUB_SHA: \$\{\{ github\.sha \}\}/);
	assert.match(workflow, /GITHUB_EVENT_NAME: \$\{\{ github\.event_name \}\}/);
});

test('central workflow uses independently supplied GitHub workflow provenance', async () => {
	const workflow = await readFile(workflowPath, 'utf8');
	assert.match(workflow, /CI_WORKFLOW_REF: \$\{\{ github\.workflow_ref \}\}/);
	assert.doesNotMatch(workflow, /CI_WORKFLOW_ID:\s*central ci/);
});

test('tolerated test diagnostics run only for failure or cancellation', async () => {
	const workflow = parse(await readFile(workflowPath, 'utf8')) as {
		jobs: Record<string, { steps?: Array<Record<string, unknown>> }>;
	};
	const expected = [
		['api', 'Upload API test results', 'suite'],
		['front-vitest', 'Upload Vitest report', 'vitest'],
		['e2e-test', 'Upload Playwright report', 'playwright'],
		['e2e-smoke', 'Upload Playwright report', 'playwright'],
	] as const;

	for (const [jobId, stepName, stepId] of expected) {
		const step = workflow.jobs[jobId].steps?.find(
			(candidate) => candidate.name === stepName,
		);
		assert.equal(
			step?.if,
			`always() && (steps.${stepId}.outcome == 'failure' || steps.${stepId}.outcome == 'cancelled')`,
			`${jobId} diagnostic upload must not depend on failure() after continue-on-error`,
		);
	}

	const rootDir = await mkdtemp(
		path.join(os.tmpdir(), 'publyapp-diagnostic-mutation-'),
	);
	await cp(path.join(repoRoot(), '.github'), path.join(rootDir, '.github'), {
		recursive: true,
	});
	const workflowFile = path.join(rootDir, '.github/workflows/ci.yml');
	const original = await readFile(workflowFile, 'utf8');
	try {
		for (const [jobId, stepName, stepId] of expected) {
			const expectedCondition = `always() && (steps.${stepId}.outcome == 'failure' || steps.${stepId}.outcome == 'cancelled')`;
			const mutation = mutateJobBlock(original, jobId, (block) =>
				block.replace(`if: ${expectedCondition}`, 'if: failure()'),
			);
			assert.notEqual(
				mutation,
				original,
				`${jobId} diagnostic mutation must change the workflow`,
			);
			await writeFile(workflowFile, mutation);
			const findings = await findCentralCiStructureProblems({ rootDir });
			assert.ok(
				findings.some((finding) => finding.includes(`${jobId}: ${stepName}`)),
				`${jobId} diagnostic mutation should fail: ${findings.join('; ')}`,
			);
		}
	} finally {
		await rm(rootDir, { recursive: true, force: true });
	}
});

test('central trigger filters are rejected in every filtered form', async () => {
	const rootDir = await mkdtemp(
		path.join(os.tmpdir(), 'publyapp-trigger-matrix-'),
	);
	await cp(path.join(repoRoot(), '.github'), path.join(rootDir, '.github'), {
		recursive: true,
	});
	const original = await readFile(
		path.join(rootDir, '.github/workflows/ci.yml'),
		'utf8',
	);
	const mutations = [
		[
			'pull_request paths',
			'  pull_request:\n    types:',
			'  pull_request:\n    paths: [apps/front/**]\n    types:',
			/trigger|pull_request/i,
		],
		[
			'pull_request paths-ignore',
			'  pull_request:\n    types:',
			'  pull_request:\n    paths-ignore: [docs/**]\n    types:',
			/trigger|pull_request/i,
		],
		[
			'pull_request branches',
			'  pull_request:\n    types:',
			'  pull_request:\n    branches: [develop]\n    types:',
			/trigger|pull_request/i,
		],
		[
			'merge_group branches',
			'  merge_group:\n',
			'  merge_group:\n    branches: [develop]\n',
			/trigger|merge_group/i,
		],
		[
			'push paths',
			'  push:\n    branches:',
			'  push:\n    paths: [apps/front/**]\n    branches:',
			/push|trigger/i,
		],
		[
			'push paths-ignore',
			'  push:\n    branches:',
			'  push:\n    paths-ignore: [docs/**]\n    branches:',
			/push|trigger/i,
		],
		[
			'push extra key',
			'  push:\n    branches:',
			'  push:\n    branches: [develop]\n    paths: []\n',
			/push|trigger/i,
		],
	] as const;

	try {
		for (const [label, needle, replacement, expected] of mutations) {
			assert.ok(original.includes(needle), `${label} fixture needle missing`);
			await writeFile(
				path.join(rootDir, '.github/workflows/ci.yml'),
				original.replace(needle, replacement),
			);
			const findings = await findCentralCiStructureProblems({ rootDir });
			assert.ok(
				findings.some((finding) => expected.test(finding)),
				`${label} should fail: ${findings.join('; ')}`,
			);
		}
	} finally {
		await rm(rootDir, { recursive: true, force: true });
	}
});

type JustRecipeParameterDump = {
	default?: unknown;
	kind?: unknown;
	name?: unknown;
	pattern?: unknown;
	[key: string]: unknown;
};

type JustRecipeDump = {
	body?: JsonValue[];
	dependencies?: Array<{ recipe?: string }>;
	parameters?: JustRecipeParameterDump[];
};

type ManifestEvidence = { mirror: string | null; reason: string };

const normalizeManifestCommand = (value: string): string =>
	value.replace(/\s+/g, ' ').trim().replace(/^@/, '');

const flattenJustNode = (node: JsonValue): string => {
	if (typeof node === 'string') {
		return node;
	}
	if (Array.isArray(node)) {
		return node.map(flattenJustNode).join('');
	}
	return '';
};

const executableWorkflowLines = (run: string): string[] =>
	run
		.split('\n')
		.map(normalizeManifestCommand)
		.filter(
			(line) =>
				line.length > 0 &&
				!line.startsWith('#') &&
				!line.startsWith('set -e') &&
				!['then', 'else', 'fi', 'done', 'esac', ';;', 'do'].includes(line),
		);

const buildExpandedJustCommands = (
	dump: Record<string, JustRecipeDump>,
): Map<string, Set<string>> => {
	const commands = new Map<string, Set<string>>();
	const addCommand = (command: string, recipeName: string): void => {
		const recipes = commands.get(command) ?? new Set<string>();
		recipes.add(recipeName);
		commands.set(command, recipes);
	};
	const canInvokeWithoutArguments = (recipe: JustRecipeDump): boolean =>
		(recipe.parameters ?? []).every(
			(parameter) =>
				(parameter.kind === 'star' && parameter.default === null) ||
				(parameter.default !== undefined && parameter.default !== null),
		);
	const visited = new Set<string>();
	const visit = (recipeName: string): void => {
		if (visited.has(recipeName)) {
			return;
		}
		visited.add(recipeName);
		const recipe = dump[recipeName];
		if (recipe === undefined) {
			return;
		}
		if (canInvokeWithoutArguments(recipe)) {
			addCommand(`just ${recipeName}`, recipeName);
			addCommand(`pnpm exec just ${recipeName}`, recipeName);
		}
		for (const dependency of recipe.dependencies ?? []) {
			if (typeof dependency.recipe === 'string') {
				visit(dependency.recipe);
			}
		}
		for (const bodyLine of recipe.body ?? []) {
			const command = normalizeManifestCommand(flattenJustNode(bodyLine));
			if (command.length === 0 || command.startsWith('#')) {
				continue;
			}
			addCommand(command, recipeName);
		}
	};
	visit('ci');
	visit('ci-full');
	return commands;
};

test('just manifest evidence recognizes real star defaults but not required singular parameters', () => {
	const justDump = JSON.parse(
		execFileSync('just', ['--dump', '--dump-format', 'json'], {
			cwd: repoRoot(),
			encoding: 'utf8',
		}),
	) as { recipes: Record<string, JustRecipeDump> };
	const devRecipe = justDump.recipes['dev'];
	const dbAdd = justDump.recipes['db-add'];
	assert.ok(devRecipe !== undefined);
	assert.ok(dbAdd !== undefined);
	const devRecipeParameter = devRecipe.parameters?.[0];
	const dbAddParameter = dbAdd.parameters?.[0];
	assert.ok(devRecipeParameter !== undefined);
	assert.ok(dbAddParameter !== undefined);
	const assertParameterSemantics = (
		parameter: JustRecipeParameterDump | undefined,
		expected: { default: unknown; kind: unknown; name: unknown },
	): void => {
		assert.deepEqual(
			{
				default: parameter?.default,
				kind: parameter?.kind,
				name: parameter?.name,
			},
			expected,
		);
	};
	const expectedDevParameter = {
		default: null,
		kind: 'star',
		name: 'args',
	};
	const expectedDbAddParameter = {
		default: null,
		kind: 'singular',
		name: 'name',
	};
	assertParameterSemantics(devRecipeParameter, expectedDevParameter);
	assertParameterSemantics(dbAddParameter, expectedDbAddParameter);
	const withHostedJustMetadata = (parameter: JustRecipeParameterDump) =>
		({
			...parameter,
			flag: false,
			help: null,
			long: null,
			max: null,
			min: null,
			multiple: false,
			short: null,
			value: null,
		}) satisfies JustRecipeParameterDump;
	const extendedDev = {
		...devRecipe,
		parameters: [withHostedJustMetadata(devRecipeParameter)],
	};
	const extendedDbAdd = {
		...dbAdd,
		parameters: [
			withHostedJustMetadata(dbAddParameter),
			...(dbAdd.parameters?.slice(1) ?? []),
		],
	};
	assert.doesNotThrow(() => {
		assertParameterSemantics(extendedDev.parameters[0], expectedDevParameter);
		assertParameterSemantics(
			extendedDbAdd.parameters[0],
			expectedDbAddParameter,
		);
	});
	const recipes = {
		ci: {
			dependencies: [{ recipe: 'dev' }, { recipe: 'db-add' }],
		},
		dev: extendedDev,
		'db-add': extendedDbAdd,
	};
	const assertClassifierSemantics = (
		candidateRecipes: Record<string, JustRecipeDump>,
	): void => {
		const commands = buildExpandedJustCommands(candidateRecipes);
		assert.equal(selectLocalRecipe(['just dev'], commands), 'dev');
		assert.equal(selectLocalRecipe(['just db-add'], commands), null);
	};
	assert.doesNotThrow(() => assertClassifierSemantics(recipes));
	assert.throws(
		() =>
			assertClassifierSemantics({
				...recipes,
				dev: {
					...extendedDev,
					parameters: [{ ...extendedDev.parameters[0], kind: 'singular' }],
				},
			}),
		assert.AssertionError,
		'kind: star must remain invocable without arguments',
	);
	for (const [label, parameter] of [
		['singular kind', { ...extendedDbAdd.parameters[0], kind: 'star' }],
		[
			'singular default',
			{ ...extendedDbAdd.parameters[0], default: 'CreateUsers' },
		],
	] as const) {
		assert.throws(
			() =>
				assertClassifierSemantics({
					...recipes,
					'db-add': {
						...extendedDbAdd,
						parameters: [
							parameter,
							...(extendedDbAdd.parameters?.slice(1) ?? []),
						],
					},
				}),
			assert.AssertionError,
			`${label} semantics must keep required singular parameters non-invocable`,
		);
	}
});

test('just manifest evidence recognizes reachable recipe invocations without claiming unreachable recipes', async () => {
	const justDump = JSON.parse(
		execFileSync('just', ['--dump', '--dump-format', 'json'], {
			cwd: repoRoot(),
			encoding: 'utf8',
		}),
	) as { recipes: Record<string, JustRecipeDump> };
	const commands = buildExpandedJustCommands(justDump.recipes);

	assert.equal(selectLocalRecipe(['just test-api'], commands), 'test-api');
	assert.equal(
		selectLocalRecipe(['pnpm exec just test-analyzers'], commands),
		'test-analyzers',
	);
	assert.equal(selectLocalRecipe(['just check'], commands), null);
});

const selectLocalRecipe = (
	lines: string[],
	commands: Map<string, Set<string>>,
): string | null => {
	if (lines.length === 0) {
		return null;
	}
	let candidates: Set<string> | undefined;
	for (const line of lines) {
		const matching = commands.get(line);
		if (matching === undefined) {
			return null;
		}
		if (candidates === undefined) {
			candidates = new Set(matching);
			continue;
		}
		candidates = new Set(
			[...candidates].filter((recipe) => matching.has(recipe)),
		);
	}
	if (candidates === undefined || candidates.size === 0) {
		return null;
	}
	return (
		[...candidates].sort((left, right) => {
			const leftCi = left.startsWith('ci-') ? 0 : 1;
			const rightCi = right.startsWith('ci-') ? 0 : 1;
			return (
				leftCi - rightCi ||
				left.length - right.length ||
				left.localeCompare(right)
			);
		})[0] ?? null
	);
};

const deriveManifestEvidence = (
	step: Record<string, unknown>,
	commands: Map<string, Set<string>>,
): ManifestEvidence => {
	const name = typeof step.name === 'string' ? step.name : '<unnamed step>';
	if (typeof step.uses === 'string') {
		return {
			mirror: null,
			reason: `Hosted-only action step "${name}" uses ${step.uses}; exact hosted fields: ${JSON.stringify({ if: step.if ?? null, with: step.with ?? null, env: step.env ?? null })}.`,
		};
	}
	const run = typeof step.run === 'string' ? step.run : '';
	const lines = executableWorkflowLines(run);
	const recipe = selectLocalRecipe(lines, commands);
	if (recipe !== null) {
		return {
			mirror: `just ${recipe}`,
			reason: `Local mirror just ${recipe} is derived from exact normalized workflow command match(es): ${JSON.stringify(lines)}.`,
		};
	}
	return {
		mirror: null,
		reason: `No exact local command match for run step "${name}"; normalized workflow command(s): ${JSON.stringify(lines)}. The recursive just call graph was checked without inferring a broader local boundary.`,
	};
};

test('central manifest derives honest evidence for every one of its 286 entries', async () => {
	const manifest = JSON.parse(
		await readFile(
			path.join(repoRoot(), 'packages/scripts-ts/src/ci-gate-manifest.json'),
			'utf8',
		),
	) as { steps: Record<string, { mirror: string | null; reason: string }> };
	const workflow = parse(await readFile(workflowPath, 'utf8')) as {
		jobs: Record<string, { steps?: Array<Record<string, unknown>> }>;
	};
	const central = Object.entries(manifest.steps).filter(([id]) =>
		id.startsWith('ci.yml::'),
	);
	assert.equal(central.length, 286);
	const justDump = JSON.parse(
		execFileSync('just', ['--dump', '--dump-format', 'json'], {
			cwd: repoRoot(),
			encoding: 'utf8',
		}),
	) as { recipes: Record<string, JustRecipeDump> };
	const commands = buildExpandedJustCommands(justDump.recipes);
	const decisions = new Set<string>();
	for (const [id, entry] of central) {
		const parts = id.split('::');
		const jobId = parts[1];
		const stepName = parts.slice(2).join('::');
		assert.ok(jobId !== undefined && stepName.length > 0, `${id} shape`);
		const step = workflow.jobs[jobId!]?.steps?.find(
			(candidate) => candidate.name === stepName,
		);
		assert.ok(step !== undefined, `${id} must bind to a parsed workflow step`);
		const evidence = deriveManifestEvidence(step!, commands);
		decisions.add(id);
		assert.deepEqual(
			{ mirror: entry.mirror, reason: entry.reason },
			evidence,
			`${id} evidence must be derived from its exact step kind and command graph`,
		);
	}
	assert.equal(decisions.size, 286);
	assert.equal(
		manifest.steps['ci.yml::quality-js::Install pnpm']?.mirror,
		null,
	);
	assert.equal(
		manifest.steps['ci.yml::quality-js::Install workspace dependencies']
			?.mirror,
		'just ci-install',
	);
	assert.equal(
		manifest.steps['ci.yml::front-build::Smoke front production server']
			?.mirror,
		null,
	);
	assert.match(
		manifest.steps['ci.yml::quality-js::Materialize .env.development']
			?.reason ?? '',
		/No exact local command match/,
	);
});

test('central manifest evidence mutations are RED for all Sol examples and generic hosted reasons', async () => {
	const rootDir = await mkdtemp(
		path.join(os.tmpdir(), 'publyapp-central-manifest-'),
	);
	await cp(path.join(repoRoot(), '.github'), path.join(rootDir, '.github'), {
		recursive: true,
	});
	await cp(
		path.join(repoRoot(), 'packages/scripts-ts/src/ci-gate-manifest.json'),
		path.join(rootDir, 'ci-gate-manifest.json'),
	);
	const manifestPath = path.join(rootDir, 'ci-gate-manifest.json');
	const original = JSON.parse(await readFile(manifestPath, 'utf8')) as {
		steps: Record<string, { mirror: string | null; reason: string }>;
	};
	const workflow = parse(
		await readFile(path.join(rootDir, '.github/workflows/ci.yml'), 'utf8'),
	) as { jobs: Record<string, { steps?: Array<Record<string, unknown>> }> };
	const justDump = JSON.parse(
		execFileSync('just', ['--dump', '--dump-format', 'json'], {
			cwd: repoRoot(),
			encoding: 'utf8',
		}),
	) as { recipes: Record<string, JustRecipeDump> };
	const commands = buildExpandedJustCommands(justDump.recipes);
	const mutations: Array<
		[string, string, (entry: { mirror: string | null; reason: string }) => void]
	> = [
		[
			'Install pnpm falsely claims a local mirror',
			'ci.yml::quality-js::Install pnpm',
			(entry) => {
				entry.mirror = 'just ci-install';
			},
		],
		[
			'workspace dependencies falsely claim hosted-only',
			'ci.yml::quality-js::Install workspace dependencies',
			(entry) => {
				entry.mirror = null;
			},
		],
		[
			'smoke production server falsely claims ci-front',
			'ci.yml::front-build::Smoke front production server',
			(entry) => {
				entry.mirror = 'just ci-front';
			},
		],
		[
			'Materialize env uses an unrelated generic boundary',
			'ci.yml::quality-js::Materialize .env.development',
			(entry) => {
				entry.reason = 'GitHub-only setup for a hosted runner boundary.';
			},
		],
		[
			'generic action reason omits actual hosted fields',
			'ci.yml::quality-js::Setup Node',
			(entry) => {
				entry.reason = 'GitHub-only setup for a hosted runner boundary.';
			},
		],
	];
	try {
		for (const [label, id, mutate] of mutations) {
			const mutated = structuredClone(original);
			const entry = mutated.steps[id];
			assert.ok(entry, `${id} fixture entry must exist`);
			mutate(entry);
			await writeFile(manifestPath, JSON.stringify(mutated, null, '\t'));
			const [, jobId, ...nameParts] = id.split('::');
			const stepName = nameParts.join('::');
			const step = workflow.jobs[jobId!]?.steps?.find(
				(candidate) => candidate.name === stepName,
			);
			assert.ok(step, `${id} fixture step must exist`);
			const expected = deriveManifestEvidence(step!, commands);
			assert.notDeepEqual(
				{ mirror: entry.mirror, reason: entry.reason },
				expected,
				`${label} must be rejected by the all-entry derivation`,
			);
		}
	} finally {
		await rm(rootDir, { recursive: true, force: true });
	}
});

type WorkflowStep = {
	run?: string;
	id?: string;
	name?: string;
	if?: string;
	with?: Record<string, unknown>;
	'continue-on-error'?: unknown;
};

test('every e2e job step is bound to a lane contract step', async () => {
	const workflow = parse(await readFile(workflowPath, 'utf8')) as {
		jobs: Record<string, { steps: WorkflowStep[] }>;
	};
	const jobs: [string, string][] = [
		['e2e-build', 'e2e-build'],
		['e2e-test', 'e2e-test/1'],
		['e2e-cleanup', 'e2e-cleanup'],
	];
	for (const [jobId, contractKey] of jobs) {
		const job = workflow.jobs[jobId];
		assert.ok(job, `${jobId} must exist`);
		const contracts = getExpectedJobLanes(contractKey);
		assert.ok(contracts, `${contractKey} must have a lane contract`);
		const covered = new Set(
			contracts.flatMap((contract) => contract.expectedSteps),
		);
		for (const step of job.steps) {
			if (step.id === undefined) {
				continue;
			}
			// #2492's attestation steps are gated by the image build/reuse
			// outcome, not by the classifier, and are not part of the lane's
			// transport contract. A first attempt may fail (continue-on-error) and is
			// retried once (#2826); a failed retry still fails the job, so the
			// aggregate gate stays red without a lane-evidence entry.
			if (step.id?.startsWith('attest-')) {
				continue;
			}
			const id =
				step.id === 'sentinel'
					? `${jobId}.not-applicable`
					: `${jobId}.${step.id.replaceAll('-', '_')}`;
			assert.ok(
				covered.has(id),
				`${jobId} step ${step.id} is outside the lane contract: a red step would leave the record green`,
			);
		}
	}
});

test('e2e evidence artifacts are attempt-scoped and the plan install is not masked', async () => {
	const workflow = parse(await readFile(workflowPath, 'utf8')) as {
		jobs: Record<string, { steps: WorkflowStep[] }>;
	};
	const step = (jobId: string, id: string): WorkflowStep => {
		const found = workflow.jobs[jobId]?.steps.find(
			(candidate) => candidate.id === id,
		);
		assert.ok(found, `${jobId} must keep step ${id}`);
		return found;
	};
	const evidence = step('e2e-test', 'evidence-upload');
	assert.match(
		String(evidence.with?.name),
		/\$\{\{ github\.run_attempt \}\}/,
		'a re-run must not upload into the previous attempt artifact',
	);
	const durations = step('e2e-cleanup', 'upload-durations');
	assert.match(
		String(durations.with?.name),
		/\$\{\{ github\.run_attempt \}\}/,
		'a re-run must not reuse the previous attempt durations',
	);
	const download = step('e2e-cleanup', 'download-shards');
	assert.equal(
		download.run,
		'node packages/scripts-ts/src/ci-e2e-shard.ts download',
		'the coverage download must go through the attempt-scoped downloader',
	);
	const planUpload = step('e2e-build', 'plan-upload');
	assert.match(
		String(planUpload.with?.name),
		/^e2e-shard-plan-\$\{\{ github\.run_attempt \}\}$/,
		'the plan artifact must be attempt-scoped',
	);
	assert.equal(
		planUpload.with?.path,
		'apps/front/e2e-artifacts/e2e-shard-plan.json',
		'the plan must travel as a file, not an env value',
	);
	assert.equal(
		planUpload.with?.['if-no-files-found'],
		"${{ github.event_name == 'merge_group' && 'error' || 'ignore' }}",
		// The plan step only writes on merge_group; on a pull_request this
		// upload is the documented no-op. On merge_group a missing plan is a
		// hard upload failure, so the artifact the shards need cannot vanish.
		'a missing plan must fail the merge_queue upload and stay a pull_request no-op',
	);
	const planInstall = step('e2e-build', 'plan-install-deps');
	assert.equal(
		planInstall['continue-on-error'],
		undefined,
		'the plan install must not be masked',
	);
});
