import { execFileSync, spawnSync } from 'node:child_process';
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	renameSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { ghJson } from './ci-gh-api.ts';
import type { GhApiRunner } from './ci-gh-api.ts';
import { isDirectRun } from './is-direct-run.ts';
import type { JsonValue } from './json-value.ts';
import { isSecondsMap, planWeighted } from './weighted-shard-plan.ts';

// Time-balanced Playwright shards planned ONCE per queue entry.
//
// The plan is computed in `e2e-build` from the same `--list` Playwright would
// run and uploaded as an artifact: a 339-test plan is ~138 kB, above Linux's
// 131,072-byte per-execve-string limit, so it never travels through an
// environment variable. The reports the shards upload are re-read here:
// `verify` proves every expected test actually ran exactly once, `record`
// stores per-file durations for the next plan.

export const SHARD_COUNT = 6;

export type TestRef = {
	key: string;
	file: string;
	project: string;
	title: string;
};
export type Durations = Record<string, number>;
export type Shard = {
	shard: number;
	files: string[];
	tests: number;
	weight: number;
};
export type Plan = {
	shards: Shard[];
	expected: TestRef[];
	durations: Durations;
};

type JsonNode = {
	file?: string;
	title?: string;
	suites?: JsonNode[];
	specs?: {
		file?: string;
		title?: string;
		tests?: {
			projectName?: string;
			results?: { status?: string; duration?: number }[];
		}[];
	}[];
};

type SpecNode = NonNullable<JsonNode['specs']>[number];
type TestNode = NonNullable<SpecNode['tests']>[number];

const hasPassed = (test: TestNode): boolean =>
	(test.results ?? []).some((result) => result.status === 'passed');

const testsOfSpec = (
	spec: SpecNode,
	reportFile: string,
	titles: string[],
	onlyPassed: boolean,
): TestRef[] => {
	const file = spec.file ?? reportFile;
	const title = [...titles, spec.title ?? ''].filter(Boolean).join(' > ');
	if (file.length === 0) {
		throw new Error(
			`playwright report spec "${title}" has no file: the report is truncated or its shape changed`,
		);
	}
	const out: TestRef[] = [];
	for (const test of spec.tests ?? []) {
		const project = test.projectName ?? '';
		if (project === '') {
			throw new Error(
				`playwright report test "${file} > ${title}" has no projectName: the report shape changed`,
			);
		}
		if (project === 'setup' || (onlyPassed && !hasPassed(test))) {
			continue;
		}
		out.push({ key: `${file}::${project}::${title}`, file, project, title });
	}
	return out;
};

/**
 * `onlyPassed` is the coverage proof: a report record exists for a test that
 * was skipped or failed too, so only a `passed` result counts as executed.
 * `--list` reports carry no results, hence the default `false` for the plan.
 */
export const flattenTests = (
	report: JsonNode,
	titles: string[] = [],
	onlyPassed = false,
): TestRef[] => {
	const path = report.title ? [...titles, report.title] : titles;
	const out: TestRef[] = (report.specs ?? []).flatMap((spec) =>
		testsOfSpec(spec, report.file ?? '', path, onlyPassed),
	);
	for (const child of report.suites ?? []) {
		out.push(...flattenTests(child, path, onlyPassed));
	}
	return out;
};
export const partition = (
	weights: { file: string; weight: number }[],
	count: number,
): string[][] => {
	// `Array.from({ length: count })` floored a fractional count and yielded no
	// shard below one; the planner only accepts integers, so keep that answer.
	const shardCount = Number.isFinite(count) ? Math.floor(count) : 0;
	if (shardCount < 1) {
		return [];
	}
	return planWeighted(
		weights.map((entry) => ({
			key: entry.file,
			count: 0,
			recorded: entry.weight,
		})),
		shardCount,
		0,
	).map((shard) => shard.items);
};
export const buildPlan = (
	tests: TestRef[],
	shardCount: number,
	durations: Durations,
) => {
	const perFile = new Map<string, number>();
	for (const test of tests) {
		perFile.set(test.file, (perFile.get(test.file) ?? 0) + 1);
	}
	const shards = planWeighted(
		[...perFile].map(([file, count]) => ({
			key: file,
			count,
			recorded: durations[file],
		})),
		shardCount,
		3,
	).map((shard, index) => ({
		shard: index + 1,
		files: shard.items,
		tests: shard.tests,
		weight: shard.weight,
	}));
	return { shards, expected: tests, durations } satisfies Plan;
};
const reportOf = (file: string): JsonNode =>
	JSON.parse(readFileSync(file, 'utf8')) as JsonNode;
/**
 * `gh run list --json` has no `runAttempt` field (nor `attempt`); the REST
 * runs endpoint exposes `id` and `run_attempt` on every run, which is what the
 * `e2e-file-durations-<attempt>` artifact name needs.
 */
export const listSuccessfulMergeQueueRuns = (
	run?: GhApiRunner,
): { id: string; attempt: string }[] => {
	const parsed = ghJson<{
		workflow_runs?: { id?: number; run_attempt?: number }[];
	}>(
		[
			'repos/{owner}/{repo}/actions/workflows/ci.yml/runs?event=merge_group&status=success&per_page=10',
		],
		undefined,
		run,
	);
	const runs: { id: string; attempt: string }[] = [];
	for (const run of parsed.workflow_runs ?? []) {
		if (typeof run.id !== 'number' || typeof run.run_attempt !== 'number') {
			continue;
		}
		runs.push({ id: String(run.id), attempt: String(run.run_attempt) });
	}
	return runs;
};
const readDurationsArtifact = (
	dir: string,
	run: { id: string; attempt: string },
): Durations | undefined => {
	const download = spawnSync(
		'gh',
		[
			'run',
			'download',
			run.id,
			'-n',
			`e2e-file-durations-${run.attempt}`,
			'-D',
			dir,
		],
		{ encoding: 'utf8' },
	);
	if (download.status !== 0) {
		return undefined;
	}
	const [file] = readdirSync(dir);
	if (file === undefined) {
		return undefined;
	}
	try {
		const parsed = JSON.parse(
			readFileSync(path.join(dir, file), 'utf8'),
		) as JsonValue;
		if (!isSecondsMap(parsed)) {
			console.log(
				`::warning::ignoring the durations artifact of run ${run.id}: it is not a file-to-seconds map; cold-start weights`,
			);
			return undefined;
		}
		return parsed;
	} catch (error) {
		console.log(
			`::warning::ignoring the unreadable durations artifact of run ${run.id} (${String(error)}); trying an older run`,
		);
		return undefined;
	}
};
const restoreDurations = () => {
	const base = mkdtempSync(path.join(os.tmpdir(), 'e2e-durations-'));
	try {
		let runs: { id: string; attempt: string }[];
		try {
			runs = listSuccessfulMergeQueueRuns();
		} catch (error) {
			console.log(
				`::warning::could not list previous merge-queue runs (${String(error)}); cold-start weights`,
			);
			return {};
		}
		for (const run of runs) {
			const durations = readDurationsArtifact(path.join(base, run.id), run);
			if (durations !== undefined) {
				return durations;
			}
		}
		return {};
	} finally {
		rmSync(base, { recursive: true, force: true });
	}
};
/** Absolute by design: Playwright resolves a relative outputFile against the
 * config directory (`apps/front`), not against this script's cwd. */
export const specListFile = (): string =>
	path.resolve('apps/front', 'e2e-artifacts', 'spec-list.json');
/** The plan travels as an attempt-scoped artifact, never as an env var. */
export const planFile = (): string =>
	path.resolve('apps/front', 'e2e-artifacts', 'e2e-shard-plan.json');
const listTests = (listFile: string): TestRef[] => {
	mkdirSync(path.dirname(listFile), { recursive: true });
	const listed = spawnSync(
		'pnpm',
		['--filter', 'front', 'exec', 'playwright', 'test', '--list'],
		{
			stdio: 'inherit',
			env: {
				...process.env,
				E2E_LANE: 'full',
				PLAYWRIGHT_JSON_OUTPUT: listFile,
			},
		},
	);
	if (listed.status !== 0) {
		throw new Error(
			`playwright --list failed with exit ${String(listed.status)}: the shard plan needs the real test list`,
		);
	}
	return flattenTests(reportOf(listFile));
};
const plan = () => {
	if (process.env.GITHUB_EVENT_NAME !== 'merge_group') {
		console.log('not a merge_queue entry: no partition to compute');
		return;
	}
	const tests = listTests(specListFile());
	if (tests.length === 0) {
		throw new Error(
			'playwright --list returned no non-setup tests: refusing to publish an empty plan',
		);
	}
	const result = buildPlan(tests, SHARD_COUNT, restoreDurations());
	for (const shard of result.shards) {
		console.log(
			`shard ${shard.shard}/${SHARD_COUNT}: ${shard.files.length} files, ${shard.tests} tests, weight ${shard.weight}`,
		);
	}
	mkdirSync(path.dirname(planFile()), { recursive: true });
	writeFileSync(planFile(), `${JSON.stringify(result)}\n`);
	console.log(`plan written to ${planFile()}`);
};
const readPlan = (): Plan => {
	const file = planFile();
	if (!existsSync(file)) {
		throw new Error(
			`${file} is missing: download the e2e-shard-plan artifact before consuming it`,
		);
	}
	const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<Plan>;
	if (!Array.isArray(parsed.shards) || !Array.isArray(parsed.expected)) {
		throw new Error(`${file} is not a shard plan`);
	}
	return parsed as Plan;
};
/**
 * A "re-run failed jobs" attempt does not re-run `e2e-build`, so its plan
 * artifact does not exist: try this attempt first, then every earlier one.
 */
const planAttempts = (): string[] => {
	const attempt = Number(process.env.GITHUB_RUN_ATTEMPT ?? '1');
	const last = Number.isInteger(attempt) && attempt > 0 ? attempt : 1;
	return Array.from({ length: last }, (_, index) => String(last - index));
};
/** Fetches the plan artifact (any attempt of this run) into `planFile()`. */
export const downloadPlan = () => {
	const runId = process.env.GITHUB_RUN_ID;
	if (runId === undefined || runId.length === 0) {
		throw new Error('GITHUB_RUN_ID is not set');
	}
	const dir = path.dirname(planFile());
	mkdirSync(dir, { recursive: true });
	for (const attempt of planAttempts()) {
		const download = spawnSync(
			'gh',
			['run', 'download', runId, '-n', `e2e-shard-plan-${attempt}`, '-D', dir],
			{ encoding: 'utf8' },
		);
		if (download.status === 0) {
			return;
		}
		const reason = (download.stderr ?? '').trim().split('\n')[0] ?? '';
		console.log(
			`::warning::plan artifact e2e-shard-plan-${attempt} is unavailable${reason.length > 0 ? ` (${reason})` : ''}; trying an earlier attempt`,
		);
	}
	throw new Error(`no plan artifact found for run ${runId}`);
};
const artifactsDir = (): string => process.env.E2E_ARTIFACTS ?? 'e2e-artifacts';
const isNonMergeQueueEvent = (): boolean => {
	const event = process.env.GITHUB_EVENT_NAME;
	return event !== undefined && event !== '' && event !== 'merge_group';
};
const REPORT_ARTIFACT = /^e2e-shard-report-(\d+)-(\d+)$/;
/** One report per shard: the highest attempt wins when a shard was re-run. */
export const latestShardReports = (names: string[]): string[] => {
	const latest = new Map<number, { attempt: number; name: string }>();
	for (const name of names) {
		const match = REPORT_ARTIFACT.exec(name);
		if (match === null) {
			continue;
		}
		const shard = Number(match[1]);
		const attempt = Number(match[2]);
		const current = latest.get(shard);
		if (current === undefined || attempt > current.attempt) {
			latest.set(shard, { attempt, name });
		}
	}
	return [...latest.values()]
		.sort((left, right) => left.name.localeCompare(right.name))
		.map((entry) => entry.name);
};
const flattenDownloadedArtifacts = (dir: string) => {
	const keep = new Set(latestShardReports(readdirSync(dir)));
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (!entry.isDirectory()) {
			continue;
		}
		const nested = path.join(dir, entry.name);
		if (!keep.has(entry.name)) {
			rmSync(nested, { recursive: true, force: true });
			continue;
		}
		for (const file of readdirSync(nested)) {
			renameSync(path.join(nested, file), path.join(dir, file));
		}
		rmSync(nested, { recursive: true, force: true });
	}
};
/** Downloads every shard report of this run, keeping the latest per shard. */
export const downloadShards = () => {
	if (isNonMergeQueueEvent()) {
		console.log('not a merge_queue entry: no shard reports to download');
		return;
	}
	const runId = process.env.GITHUB_RUN_ID;
	if (runId === undefined || runId.length === 0) {
		throw new Error('GITHUB_RUN_ID is not set');
	}
	const dir = artifactsDir();
	rmSync(dir, { recursive: true, force: true });
	mkdirSync(dir, { recursive: true });
	execFileSync(
		'gh',
		['run', 'download', runId, '-p', 'e2e-shard-report-*', '-D', dir],
		{ stdio: 'inherit' },
	);
	flattenDownloadedArtifacts(dir);
	downloadPlan();
};
const verify = () => {
	if (isNonMergeQueueEvent()) {
		console.log('not a merge_queue entry: no coverage proof to run');
		return;
	}
	const planned = readPlan();
	const expected = planned.expected;
	if (expected.length === 0) {
		throw new Error(
			'the shard plan has no expected tests: refusing to certify an empty plan',
		);
	}
	const dir = artifactsDir();
	// Only a `passed` result counts: a skipped/fixme test is still listed in
	// the report, with a `skipped` result, and it never ran.
	const observed: TestRef[] = readdirSync(dir)
		.filter((file) => file.endsWith('.json') && file.startsWith('playwright-'))
		.flatMap((file) => flattenTests(reportOf(path.join(dir, file)), [], true));
	const counts = new Map<string, number>();
	for (const test of observed) {
		counts.set(test.key, (counts.get(test.key) ?? 0) + 1);
	}
	const expectedKeys = new Set(expected.map((test) => test.key));
	const problems: string[] = [];
	for (const test of expected) {
		const seen = counts.get(test.key) ?? 0;
		if (seen !== 1) {
			problems.push(
				`${seen === 0 ? 'missing' : 'duplicated'} test ${test.key} (ran ${seen} times)`,
			);
		}
	}
	for (const [key, seen] of counts) {
		if (!expectedKeys.has(key)) {
			problems.push(`unexpected test ${key} (ran ${seen} times)`);
		}
	}
	console.log(
		`coverage: ${expected.length} expected tests, ${observed.length} executed records`,
	);
	for (const problem of problems) {
		console.error(`::error::${problem}`);
	}
	if (problems.length > 0) {
		process.exit(1);
	}
	console.log('coverage: every expected test ran exactly once');
};
const record = () => {
	if (isNonMergeQueueEvent()) {
		console.log('not a merge_queue entry: no durations to record');
		return;
	}
	const durations: Durations = {};
	const dir = artifactsDir();
	for (const file of readdirSync(dir).filter(
		(name) => name.startsWith('playwright-') && name.endsWith('.json'),
	)) {
		const walk = (node: JsonNode) => {
			for (const spec of node.specs ?? []) {
				const filePath = spec.file ?? node.file ?? '';
				const durationsOf = (spec.tests ?? []).flatMap((test) =>
					((test as { results?: { duration?: number }[] }).results ?? []).map(
						(result) => result.duration ?? 0,
					),
				);
				const seconds = Math.max(0, ...durationsOf) / 1000;
				if (filePath.length > 0) {
					durations[filePath] = (durations[filePath] ?? 0) + seconds;
				}
			}
			for (const child of node.suites ?? []) {
				walk(child);
			}
		};
		walk(reportOf(path.join(dir, file)));
	}
	writeFileSync(
		process.env.E2E_OUT ?? path.join(dir, 'playwright-file-durations.json'),
		`${JSON.stringify(durations, null, 2)}\n`,
	);
};
const escape = (value: string): string =>
	value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Playwright matches positional filters against the ABSOLUTE test path, so the
 * anchor must allow the leading directories. `^(?:file)$` matches nothing.
 */
export const specFilter = (file: string): string => `(?:^|/)${escape(file)}$`;
export const PLAYWRIGHT_PROJECTS = [
	'chromium',
	'chromium-faults',
	'chromium-hermetic-source',
	'chromium-hermetic-counter',
] as const;
/** `--with-deps` installs the shared libraries Chromium needs on a bare runner. */
export const PLAYWRIGHT_INSTALL_ARGS = [
	'install',
	'chromium',
	'--with-deps',
] as const;
export const shardTestArgs = (entry: Shard): string[] => [
	'test',
	...PLAYWRIGHT_PROJECTS.map((project) => `--project=${project}`),
	...entry.files.map(specFilter),
];
const spawnPlaywright = (args: string[]) => {
	const result = spawnSync(
		'pnpm',
		['--filter', 'front', 'exec', 'playwright', ...args],
		{ stdio: 'inherit' },
	);
	if (result.status !== 0) {
		process.exit(result.status ?? 1);
	}
};
export const runShard = () => {
	const shard = Number(process.argv[2] ?? process.env.MATRIX_SHARD ?? 0);
	// The plan lives only in the run's artifact: never read a checked-out file.
	downloadPlan();
	const plan = readPlan();
	const entry = plan.shards.find((candidate) => candidate.shard === shard);
	if (entry === undefined) {
		throw new Error(`the plan has no shard ${shard}`);
	}
	console.log(
		`shard ${shard}: ${entry.files.length} files, ${entry.tests} tests`,
	);
	if (entry.files.length > 0) {
		spawnPlaywright([...PLAYWRIGHT_INSTALL_ARGS]);
		spawnPlaywright(shardTestArgs(entry));
	}
	if (shard === 1) {
		const contrast = spawnSync(
			'pnpm',
			['--filter', 'front', 'test:drawer-contrast'],
			{
				stdio: 'inherit',
			},
		);
		if (contrast.status !== 0) {
			process.exit(contrast.status ?? 1);
		}
	}
};

if (isDirectRun(import.meta.url)) {
	const command = process.argv[2];
	if (command === 'plan') {
		plan();
	} else if (command === 'download') {
		downloadShards();
	} else if (command === 'verify') {
		verify();
	} else if (command === 'record') {
		// A failed suite has no trustworthy durations to record; the run is
		// already red through `verify`, so skip instead of failing this step.
		if (process.env.E2E_TEST_RESULT === 'success') {
			record();
		} else {
			console.log('the full e2e lane did not succeed: skipping durations');
		}
	} else {
		throw new Error('usage: ci-e2e-shard.ts <plan|download|verify|record>');
	}
}
