import { describe, expect, it } from 'vitest';

import { isDevelopPush } from './ci-develop-push-certification.ts';
import {
	assertTimingsComplete,
	selectApiShardJobs,
} from './gen-api-test-timings.ts';
import type { JsonValue } from './json-value.ts';

const jobs = (entries: JsonValue[]) => ({
	total_count: entries.length,
	jobs: entries,
});

const shard = (index: number, conclusion = 'success'): JsonValue => ({
	id: index,
	name: `API test suite (${index}/4)`,
	conclusion,
});

describe('gen-api-test-timings shard job selection', () => {
	it('keeps every green API shard job and sorts them by name', () => {
		expect(
			selectApiShardJobs(
				jobs([
					shard(3),
					shard(1),
					{ id: 9, name: 'API contract', conclusion: 'success' },
					shard(2),
					shard(4),
				]),
			),
		).toEqual([
			{ id: 1, name: 'API test suite (1/4)' },
			{ id: 2, name: 'API test suite (2/4)' },
			{ id: 3, name: 'API test suite (3/4)' },
			{ id: 4, name: 'API test suite (4/4)' },
		]);
	});

	it('refuses a failed, skipped, missing or mismatched shard instead of dropping it', () => {
		expect(() =>
			selectApiShardJobs(jobs([shard(1), shard(2, 'failure')])),
		).toThrow(/concluded failure, not success/);
		expect(() =>
			selectApiShardJobs(jobs([shard(1), shard(2, 'skipped')])),
		).toThrow(/concluded skipped, not success/);
		expect(() => selectApiShardJobs(jobs([shard(1), shard(3)]))).toThrow(
			/not exactly 1\.\.4/,
		);
		expect(() =>
			selectApiShardJobs(
				jobs([
					shard(1),
					{ id: 2, name: 'API test suite (2/8)', conclusion: 'success' },
				]),
			),
		).toThrow(/disagree on the shard count/);
	});

	it('refuses a partial jobs page instead of silently dropping shards', () => {
		expect(() =>
			selectApiShardJobs({
				total_count: 120,
				jobs: [shard(1)],
			}),
		).toThrow(/raise per_page/);
	});

	it('fails loudly on a job without an id or a name', () => {
		expect(() =>
			selectApiShardJobs(jobs([{ name: 'API test suite (1/4)' }])),
		).toThrow(/id\/name/);
		expect(() => selectApiShardJobs({ jobs: 'nope' })).toThrow(/jobs array/);
	});
});

describe('gen-api-test-timings source guards', () => {
	it('accepts only a push on develop', () => {
		expect(isDevelopPush('push', 'refs/heads/develop')).toBe(true);
		expect(isDevelopPush('pull_request', 'refs/heads/develop')).toBe(false);
		expect(isDevelopPush('push', 'refs/heads/feat/x')).toBe(false);
	});

	it('rejects a partial (module-filtered) timings set', () => {
		expect(() => assertTimingsComplete(400, 424, 7)).not.toThrow();
		expect(() => assertTimingsComplete(381, 424, 7)).not.toThrow();
		expect(() => assertTimingsComplete(380, 424, 7)).toThrow(
			/below 90 % of the committed file's 424/,
		);
		expect(() => assertTimingsComplete(10, undefined, 7)).not.toThrow();
	});
});
