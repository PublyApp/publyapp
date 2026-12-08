import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import {
	parseShardLog,
	readTimings,
	serializeTimings,
	timingsPath,
} from './api-test-timings.ts';
import type { Timings } from './api-test-timings.ts';
import { isDevelopPush } from './ci-develop-push-certification.ts';
import { GH_LOG_MAX_BUFFER, ghJson, ghText } from './ci-gh-api.ts';
import { isDirectRun } from './is-direct-run.ts';
import { isRecord, jsonText } from './json-value.ts';
import type { JsonValue } from './json-value.ts';

export const MIN_MEASURED_CLASS_RATIO = 0.9;

type Run = {
	id: number;
	headSha: string;
	event: string;
	headBranch: string;
	status: string;
	conclusion: string | null;
};

type ApiJob = { id: number; name: string };

const listRuns = (): Run[] => {
	const parsed = ghJson<{ workflow_runs?: Run[] }>([
		'repos/{owner}/{repo}/actions/runs?branch=develop&event=push&status=success&per_page=20',
	]);
	if (!isRecord(parsed) || !Array.isArray(parsed.workflow_runs)) {
		throw new Error('gh api did not return a workflow_runs array');
	}
	return parsed.workflow_runs;
};

const API_JOB = /^API test suite \((\d+)\/(\d+)\)$/;

type ShardJob = ApiJob & { shard: number; total: number };

const shardJobOf = (entry: JsonValue): ShardJob | undefined => {
	if (
		!isRecord(entry) ||
		typeof entry.id !== 'number' ||
		typeof entry.name !== 'string'
	) {
		throw new Error('gh run jobs entry is missing id/name');
	}
	const match = API_JOB.exec(entry.name);
	if (match === null) {
		return undefined;
	}
	if (entry.conclusion !== 'success') {
		throw new Error(
			`${entry.name} concluded ${jsonText(entry.conclusion)}, not success`,
		);
	}
	return {
		id: entry.id,
		name: entry.name,
		shard: Number(match[1]),
		total: Number(match[2]),
	};
};

export const selectApiShardJobs = (jobs: JsonValue): ApiJob[] => {
	if (!isRecord(jobs) || !Array.isArray(jobs.jobs)) {
		throw new Error('gh run jobs did not return a jobs array');
	}
	if (
		typeof jobs.total_count === 'number' &&
		jobs.total_count > jobs.jobs.length
	) {
		throw new Error(
			`gh run jobs returned ${jobs.jobs.length}/${jobs.total_count} jobs; raise per_page`,
		);
	}
	const selected: ShardJob[] = [];
	let total: number | undefined;
	for (const entry of jobs.jobs) {
		const job = shardJobOf(entry);
		if (job === undefined) {
			continue;
		}
		if (total !== undefined && job.total !== total) {
			throw new Error(
				`API shard jobs disagree on the shard count (${total} vs ${job.total})`,
			);
		}
		total = job.total;
		selected.push(job);
	}
	if (total !== undefined) {
		selected.sort((left, right) => left.shard - right.shard);
		if (
			selected.length !== total ||
			selected.some((job, index) => job.shard !== index + 1)
		) {
			throw new Error(
				`API shard jobs are ${selected.map((job) => job.shard).join(', ')}, not exactly 1..${total}`,
			);
		}
	}
	return selected
		.sort((left, right) => left.name.localeCompare(right.name))
		.map(({ id, name }) => ({ id, name }));
};

const assertDevelopPush = (run: Run): void => {
	if (!isDevelopPush(run.event, `refs/heads/${run.headBranch}`)) {
		throw new Error(
			`run ${run.id} is a ${run.event} run on ${run.headBranch}, not a push on develop: its API lane may be module-filtered`,
		);
	}
	if (run.status !== 'completed' || run.conclusion !== 'success') {
		throw new Error(
			`run ${run.id} is ${run.status}/${String(run.conclusion)}, not a completed successful run`,
		);
	}
};

export const assertTimingsComplete = (
	measured: number,
	previous: number | undefined,
	runId: number,
): void => {
	if (previous === undefined) {
		return;
	}
	const floor = Math.floor(previous * MIN_MEASURED_CLASS_RATIO);
	if (measured < floor) {
		throw new Error(
			`run ${runId} measured ${measured} classes, below 90 % of the committed file's ${previous}: the API lane was probably module-filtered`,
		);
	}
};

const timingsOf = (jobs: ApiJob[]): Timings => {
	const merged: Timings = new Map();
	for (const job of jobs) {
		const measured = parseShardLog(
			ghText(
				[`repos/{owner}/{repo}/actions/jobs/${job.id}/logs`],
				GH_LOG_MAX_BUFFER,
			),
		);
		if (measured.size === 0) {
			throw new Error(`${job.name} log contains no executed test line`);
		}
		for (const [className, seconds] of measured) {
			if (merged.has(className)) {
				throw new Error(
					`${className} was measured in more than one shard of the run`,
				);
			}
			merged.set(className, seconds);
		}
	}
	return merged;
};

const generate = () => {
	for (const run of listRuns()) {
		assertDevelopPush(run);
		const jobs = selectApiShardJobs(
			ghJson([`repos/{owner}/{repo}/actions/runs/${run.id}/jobs?per_page=100`]),
		);
		if (jobs.length === 0) {
			console.log(`run ${run.id}: API lane did not run, trying an older run`);
			continue;
		}
		const timings = timingsOf(jobs);
		const previous = existsSync(timingsPath()) ? readTimings().size : undefined;
		assertTimingsComplete(timings.size, previous, run.id);
		const source = `ci.yml run ${run.id} (push on develop, ${run.headSha})`;
		const file = timingsPath();
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(file, serializeTimings(source, timings));
		console.log(
			`API test timings: ${timings.size} classes from ${jobs.length} shards of run ${run.id} -> ${timingsPath()}`,
		);
		return;
	}
	throw new Error('no recent successful develop push ran the API lane');
};

if (isDirectRun(import.meta.url)) {
	generate();
}
