import { describe, expect, test } from 'vitest';

import {
	REPORT_TITLE,
	findStalled,
	ghPort,
	runReport,
	type Figures,
	type Item,
	type MergedPr,
	type WeeklyPort,
} from './weekly-promised-report.ts';

const now = new Date('2026-12-28T04:00:00Z');
const item = (
	number: number,
	createdAt: string,
	title = `Issue ${String(number)}`,
): Item => ({
	number,
	title,
	url: `https://example.test/${String(number)}`,
	createdAt,
});
const pr = (
	number: number,
	mergedAt: string,
	body = '',
	closes: number[] = [],
): MergedPr => ({
	number,
	url: `https://example.test/pull/${String(number)}`,
	mergedAt,
	body,
	closes,
});
const figures = (complexity: number): Figures => ({
	api: { complexityPer1k: complexity, duplicationPer1k: 10 },
});

const fakePort = (overrides: Partial<WeeklyPort> = {}) => {
	const writes: string[][] = [];
	const port: WeeklyPort = {
		openIssues: (label) =>
			label === 'promised'
				? [
						item(1, '2026-11-01T00:00:00Z'),
						item(2, '2026-12-01T00:00:00Z'),
						item(3, '2026-12-27T00:00:00Z'),
					]
				: [item(9, '2026-12-01T00:00:00Z', 'Paused issue')],
		openPullRequests: () => [item(10, '2026-12-01T00:00:00Z', 'Paused PR')],
		mergedPullRequests: () => [
			pr(50, '2026-12-01T00:00:00Z', 'Part of #2'),
			pr(51, '2026-12-27T00:00:00Z', '', [3]),
		],
		quality: () => figures(80),
		findReport: () => null,
		createReport: (title, body) => writes.push(['create', title, body]),
		updateReport: (number, body) =>
			writes.push(['update', String(number), body]),
		...overrides,
	};
	return { port, writes };
};

describe('findStalled', () => {
	test('lists old issues oldest first and skips the recent ones', () => {
		const stalled = findStalled(
			[
				item(2, '2026-11-20T00:00:00Z'),
				item(1, '2026-11-01T00:00:00Z'),
				item(3, '2026-12-27T00:00:00Z'),
			],
			[pr(50, '2026-12-01T00:00:00Z', 'Part of #2')],
			now,
		);
		expect(stalled.map((entry) => entry.issue.number)).toEqual([1, 2]);
		expect(stalled[1]?.last?.number).toBe(50);
		expect(stalled[0]?.last).toBeNull();
	});

	test('a closing reference counts, and #2 does not match #20', () => {
		const stalled = findStalled(
			[item(2, '2026-11-01T00:00:00Z'), item(20, '2026-11-01T00:00:00Z')],
			[
				pr(60, '2026-12-27T00:00:00Z', 'Part of #20'),
				pr(61, '2026-12-26T00:00:00Z', '', [2]),
			],
			now,
		);
		expect(stalled).toEqual([]);
	});
});

describe('runReport', () => {
	test('creates the report once, with every section', () => {
		const { port, writes } = fakePort();
		const body = runReport(port, { dryRun: false, now });

		expect(writes).toHaveLength(1);
		expect(writes[0]?.slice(0, 2)).toEqual(['create', REPORT_TITLE]);
		expect(body).toContain(
			'[#1](https://example.test/1) Issue 1: no merged pull request',
		);
		expect(body).toContain(
			'last merged [#50](https://example.test/pull/50) on 2026-12-01',
		);
		expect(body).not.toContain('Issue 3');
		expect(body).toContain('[#9](https://example.test/9) Paused issue');
		expect(body).toContain('[#10](https://example.test/10) Paused PR');
		expect(body).toContain(
			'- api: complexity 80.0 (new), duplication 10.0 (new)',
		);
	});

	test('replaces the body and compares with the previous figures', () => {
		const first = runReport(fakePort().port, {
			dryRun: true,
			now: new Date('2026-12-21T04:00:00Z'),
		});
		const { port, writes } = fakePort({
			quality: () => figures(78.5),
			findReport: () => ({ number: 7, body: first }),
		});
		const body = runReport(port, { dryRun: false, now });

		expect(writes[0]?.slice(0, 2)).toEqual(['update', '7']);
		expect(body).toContain('complexity 78.5 (-1.5)');
	});

	test('a second run on the same day keeps the week-old comparison', () => {
		const first = runReport(fakePort().port, {
			dryRun: true,
			now: new Date('2026-12-21T04:00:00Z'),
		});
		const monday = runReport(
			fakePort({
				quality: () => figures(78.5),
				findReport: () => ({ number: 7, body: first }),
			}).port,
			{ dryRun: true, now },
		);
		const again = runReport(
			fakePort({
				quality: () => figures(77),
				findReport: () => ({ number: 7, body: monday }),
			}).port,
			{ dryRun: true, now },
		);
		expect(again).toContain('complexity 77.0 (-3.0)');
	});

	test('a dry run writes nothing', () => {
		const { port, writes } = fakePort();
		runReport(port, { dryRun: true, now });
		expect(writes).toEqual([]);
	});
});

describe('ghPort', () => {
	const page = (number: number, closes: number[], next: string | null) => ({
		data: {
			repository: {
				pullRequests: {
					pageInfo: { hasNextPage: next !== null, endCursor: next },
					nodes: [
						{
							number,
							url: 'u',
							mergedAt: 'd',
							body: '',
							closingIssuesReferences: {
								nodes: closes.map((n) => ({ number: n })),
							},
						},
					],
				},
			},
		},
	});

	test('reads through the given runner only, page after page', () => {
		const calls: string[][] = [];
		const port = ghPort(
			'org/repo',
			(args) => {
				calls.push(args);
				const second = args.includes('after=c1');
				const graphql = second ? page(6, [], null) : page(5, [3], 'c1');
				const out = args[0] === 'api' ? graphql : [];
				return { status: 0, stdout: JSON.stringify(out), stderr: '' };
			},
			() => figures(1),
		);

		const merged = port.mergedPullRequests();
		expect(merged.map((pr) => pr.number)).toEqual([5, 6]);
		expect(merged[0]?.closes).toEqual([3]);
		expect(port.findReport(REPORT_TITLE)).toBeNull();
		port.createReport('t', 'b');
		expect(calls.at(-1)?.slice(0, 2)).toEqual(['issue', 'create']);
		expect(calls.at(-1)).toContain('org/repo');
	});
});
