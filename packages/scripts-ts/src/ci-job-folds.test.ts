import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { test } from 'vitest';
import { parse, stringify } from 'yaml';

import {
	centralParentKeys,
	classifierCondition,
	expectedJobIfExpression,
	expectedUpstreamJobKeys,
	parentIsExpected,
	validateCentralParentResults,
} from './check-ci-gate-aggregation.ts';
import { findCentralCiStructureProblems } from './check-ci-gate-structure.ts';
import {
	expandFoldedJobs,
	foldedLabels,
	hostJobIdOf,
	hostJobIdsOf,
} from './ci-job-folds.ts';
import type { CiJobFolds } from './ci-job-folds.ts';
import { repoRoot } from './repo-root.ts';

const AUDIT_FOLDS: CiJobFolds = {
	audits: {
		name: 'Audit dependencies',
		replaces: [
			'Audit development dependencies',
			'Audit production dependencies',
		],
		lanes: ['audit-development', 'audit-production'],
	},
};

type StepEnv = {
	CI_JOB_KEY?: string;
	R?: string;
	CI_STEP_RESULTS?: string;
	CI_CENTRAL_RESULTS?: string;
};
type Step = { id?: string; name?: string; env?: StepEnv };
type Job = { steps: Step[]; [key: string]: unknown };
type Doc = { jobs: Record<string, Job> };

const collector = (key: string): Step => ({
	name: `Collect ci-lane-result [${key}]`,
	env: { CI_JOB_KEY: key },
});

test('a folded lane key resolves to its host and unfolded keys to themselves', () => {
	assert.equal(hostJobIdOf('audit-production', AUDIT_FOLDS), 'audits');
	assert.equal(hostJobIdOf('guards', AUDIT_FOLDS), 'guards');
	assert.deepEqual(
		hostJobIdsOf(['audit-development', 'audit-production', 'api'], AUDIT_FOLDS),
		['audits', 'api'],
	);
	assert.deepEqual(
		foldedLabels(
			[
				'x',
				'Audit development dependencies',
				'Audit production dependencies',
				'y',
			],
			AUDIT_FOLDS,
		),
		['x', 'Audit dependencies', 'y'],
	);
});

test('expansion gives each lane its own step-id namespace over the shared setup', () => {
	const jobs = {
		both: {
			steps: [
				{ id: 'checkout', name: 'Checkout' },
				{ id: 'a__install', name: 'Install [a]' },
				{ id: 'b__install', name: 'Install [b]' },
				{
					...collector('a'),
					env: { CI_JOB_KEY: 'a', R: '${{ steps.a__install.outcome }}' },
				},
				collector('b'),
			],
		},
	};
	const folds: CiJobFolds = {
		both: { name: 'Both', replaces: [], lanes: ['a', 'b'] },
	};
	const expanded = expandFoldedJobs(jobs, folds);
	assert.deepEqual(expanded.findings, []);
	assert.deepEqual(Object.keys(expanded.jobs), ['a', 'b']);
	assert.deepEqual(
		expanded.jobs.a.steps.map((step) => step.id ?? step.name),
		['checkout', 'install', 'Collect ci-lane-result'],
	);
	assert.equal(expanded.jobs.a.steps[2].env?.R, '${{ steps.install.outcome }}');
	assert.deepEqual(
		expanded.jobs.b.steps.map((step) => step.id ?? step.name),
		['checkout', 'install', 'Collect ci-lane-result'],
	);
});

test('expansion reports renamed, mis-attributed, duplicated and untagged steps', () => {
	const folds: CiJobFolds = {
		both: { name: 'Both', replaces: [], lanes: ['a', 'b'] },
	};
	const findingsFor = (steps: Step[]): string[] =>
		expandFoldedJobs({ both: { steps } }, folds).findings;
	assert.match(
		findingsFor([{ name: 'Run [c]' }, collector('a'), collector('b')]).join(),
		/unknown lane c/,
	);
	assert.match(
		findingsFor([
			{ id: 'b__x', name: 'X [a]' },
			collector('a'),
			collector('b'),
		]).join(),
		/attributed to lane a by its name but to lane b by its id/,
	);
	assert.match(
		findingsFor([
			{ id: 'x', name: 'X [a]' },
			collector('a'),
			collector('b'),
		]).join(),
		/attributed to lane a by its name but to lane none by its id/,
	);
	assert.match(
		findingsFor([collector('a'), collector('a'), collector('b')]).join(),
		/lane a has 2 collectors/,
	);
	assert.match(
		findingsFor([
			{ name: 'Collect ci-lane-result' },
			collector('a'),
			collector('b'),
		]).join(),
		/collector must belong to exactly one lane/,
	);
	assert.match(
		findingsFor([
			{ id: 'k', name: 'K' },
			{ id: 'k', name: 'K2' },
			collector('a'),
			collector('b'),
		]).join(),
		/step id k is used more than once/,
	);
	assert.match(
		findingsFor([
			{ id: 'lint', name: 'Lint' },
			{ id: 'a__lint', name: 'Lint [a]' },
			collector('a'),
			collector('b'),
		]).join(),
		/both\/a: step id lint is used more than once/,
	);
	assert.match(
		findingsFor([
			{ ...collector('a'), env: { CI_JOB_KEY: 'b' } },
			collector('b'),
		]).join(),
		/lane a collector must set CI_JOB_KEY/,
	);
});

test('the aggregator maps parents, job conditions and results through the fold', () => {
	assert.ok(centralParentKeys(AUDIT_FOLDS).includes('audits'));
	assert.ok(!centralParentKeys(AUDIT_FOLDS).includes('audit-production'));
	assert.equal(
		parentIsExpected('audits', ['audit-production'], AUDIT_FOLDS),
		true,
	);
	assert.equal(parentIsExpected('audits', ['guards'], AUDIT_FOLDS), false);
	assert.equal(
		expectedJobIfExpression('audits', AUDIT_FOLDS),
		classifierCondition('audits', ['quality']),
	);
	const outputs = {
		quality: 'true',
		front: 'false',
		api: 'false',
		e2e: 'false',
		docs: 'false',
		react: 'false',
	};
	assert.ok(
		expectedUpstreamJobKeys(outputs, 'pull_request', AUDIT_FOLDS).includes(
			'audit-development',
		),
		'the artifact key set stays per lane',
	);
	const expected = expectedUpstreamJobKeys(
		outputs,
		'pull_request',
		AUDIT_FOLDS,
	);
	const results = Object.fromEntries(
		centralParentKeys(AUDIT_FOLDS).map((parent) => [
			parent,
			parentIsExpected(parent, expected, AUDIT_FOLDS) ? 'success' : 'skipped',
		]),
	);
	const failures: string[] = [];
	validateCentralParentResults(results, expected, failures, AUDIT_FOLDS);
	assert.deepEqual(failures, []);
	const stale = { ...results, 'audit-production': 'success' };
	validateCentralParentResults(stale, expected, failures, AUDIT_FOLDS);
	assert.match(
		failures.join(),
		/unknown central parent result audit-production/,
	);
	failures.length = 0;
	validateCentralParentResults(
		{ ...results, audits: 'skipped' },
		expected,
		failures,
		AUDIT_FOLDS,
	);
	assert.match(failures.join(), /central parent audits must be success/);
	assert.throws(
		() =>
			expectedJobIfExpression('x', {
				x: { name: 'x', replaces: [], lanes: ['e2e-smoke', 'e2e-build'] },
			}),
		/different event scopes/,
	);
	assert.throws(
		() =>
			expectedJobIfExpression('x', {
				x: { name: 'x', replaces: [], lanes: ['e2e-test', 'e2e-build'] },
			}),
		/different event scopes/,
	);
});

const tagLane = (steps: Step[], key: string): Step[] => {
	const own = new Set(
		steps.map((step) => step.id).filter((id) => id !== undefined),
	);
	return steps.map((step) => {
		let text = JSON.stringify(step);
		for (const id of own) {
			text = text.replaceAll(`steps.${id}.`, `steps.${key}__${id}.`);
		}
		const copy = JSON.parse(text) as Step;
		copy.name = `${copy.name} [${key}]`;
		if (copy.id !== undefined) {
			copy.id = `${key}__${copy.id}`;
		}
		return copy;
	});
};

const foldedParent = (id: string): string[] => {
	if (id === 'audit-development') {
		return ['audits'];
	}
	return id === 'audit-production' ? [] : [id];
};

const foldGate = (gate: Job): void => {
	gate.needs = (gate.needs as string[]).flatMap(foldedParent);
	for (const step of gate.steps) {
		const raw = step.env?.CI_CENTRAL_RESULTS;
		if (raw === undefined) {
			continue;
		}
		const parents = Object.keys(JSON.parse(raw) as object).flatMap(
			foldedParent,
		);
		const results = Object.fromEntries(
			parents.map((key) => [key, `\${{ needs.${key}.result }}`]),
		);
		step.env = { ...step.env, CI_CENTRAL_RESULTS: JSON.stringify(results) };
	}
};

const foldedAuditJob = (dev: Job, prod: Job) => {
	const shared = dev.steps.slice(0, 3);
	const sharedIds = new Set(shared.map((step) => step.id));
	const laneOf = (job: Job, key: string): Step[] =>
		tagLane(
			job.steps.slice(3).filter((step) => !sharedIds.has(step.id)),
			key,
		);
	return {
		...dev,
		name: 'Audit dependencies',
		steps: [
			...shared,
			...laneOf(dev, 'audit-development'),
			...laneOf(prod, 'audit-production'),
		],
	};
};

/** The real ci.yml with the two audit jobs folded into one two-collector job. */
const foldedWorkflow = (workflow: Doc) => {
	const jobs = workflow.jobs;
	const folded = foldedAuditJob(
		jobs['audit-development'],
		jobs['audit-production'],
	);
	const rebuilt: Record<string, Job> = {};
	for (const [id, job] of Object.entries(jobs)) {
		for (const host of foldedParent(id)) {
			rebuilt[host] = host === 'audits' ? folded : job;
		}
	}
	foldGate(rebuilt.gate);
	return { ...workflow, jobs: rebuilt };
};

const foldedProblems = async (
	mutate: (doc: Doc) => void,
	folds: CiJobFolds | undefined,
): Promise<string[]> => {
	const rootDir = await mkdtemp(path.join(os.tmpdir(), 'publyapp-ci-folds-'));
	try {
		await cp(path.join(repoRoot(), '.github'), path.join(rootDir, '.github'), {
			recursive: true,
		});
		const file = path.join(rootDir, '.github/workflows/ci.yml');
		const original = parse(await readFile(file, 'utf8')) as Doc;
		const doc = folds === undefined ? original : foldedWorkflow(original);
		mutate(doc);
		await writeFile(file, stringify(doc, { lineWidth: 0 }));
		return await findCentralCiStructureProblems({ rootDir, folds });
	} finally {
		await rm(rootDir, { recursive: true, force: true });
	}
};

const newFindings = async (
	mutate: (doc: Doc) => void,
	baseline: string[],
): Promise<string[]> =>
	(await foldedProblems(mutate, AUDIT_FOLDS)).filter(
		(finding) => !baseline.includes(finding),
	);

const audits = (doc: Doc): Job => doc.jobs.audits;

test('the structure checker accepts a correct two-collector job and fails closed on a broken one', async () => {
	const baseline = await foldedProblems(() => undefined, undefined);
	assert.deepEqual(await newFindings(() => undefined, baseline), []);

	const cases: Array<[string, (doc: Doc) => void, RegExp]> = [
		[
			'a missing lane',
			(doc) => {
				audits(doc).steps = audits(doc).steps.filter(
					(step) => !step.name?.endsWith('[audit-production]'),
				);
			},
			/Audit dependencies: missing if: always\(\) ci-lane-result collector/,
		],
		[
			'a duplicated lane collector',
			(doc) => {
				const lane = audits(doc).steps.filter((step) =>
					step.name?.includes('Collect'),
				);
				audits(doc).steps.push({ ...lane[1] });
			},
			/audits: lane audit-production has 2 collectors/,
		],
		[
			'a renamed lane',
			(doc) => {
				for (const step of audits(doc).steps) {
					step.name = step.name?.replace('[audit-production]', '[audit-prod]');
				}
			},
			/unknown lane audit-prod/,
		],
		[
			'a step attributed to the other lane by id',
			(doc) => {
				const step = audits(doc).steps.find(
					(candidate) => candidate.id === 'audit-production__audit',
				);
				assert.ok(step);
				step.id = 'audit-development__audit-copy';
			},
			/attributed to lane audit-production by its name but to lane audit-development by its id/,
		],
		[
			'a collector reading the other lane step outcome',
			(doc) => {
				const lane = audits(doc).steps.find(
					(step) => step.name === 'Collect ci-lane-result [audit-production]',
				);
				assert.ok(lane?.env);
				lane.env.CI_STEP_RESULTS = lane.env.CI_STEP_RESULTS?.replace(
					'steps.audit-production__audit.outcome',
					'steps.audit-development__audit.outcome',
				);
			},
			/audit-production: CI_STEP_RESULTS\.audit-production\.audit\.outcome must be exactly/,
		],
		[
			'a lane upload removed',
			(doc) => {
				audits(doc).steps = audits(doc).steps.filter(
					(step) => step.name !== 'Upload ci-lane-result [audit-production]',
				);
			},
			/audit-production::Upload ci-lane-result: expected exactly one upload-artifact producer, found 0/,
		],
	];
	for (const [label, mutate, expected] of cases) {
		const findings = await newFindings(mutate, baseline);
		assert.ok(
			findings.some((finding) => expected.test(finding)),
			`${label} must be rejected: ${findings.join(' | ')}`,
		);
	}
});
