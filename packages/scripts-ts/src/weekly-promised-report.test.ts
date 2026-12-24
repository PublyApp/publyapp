import { describe, expect, test } from 'vitest';

import type { JsonValue } from './json-value.ts';
import {
	REPORT_TITLE,
	findStalled,
	cli,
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
const figures = (complexity: number, overCap = 3): Figures => ({
	api: { complexityPer1k: complexity, duplicationPer1k: 10, overCap },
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
				: [
						item(
							9,
							'2026-12-01T00:00:00Z',
							'Paused @someone <b>issue</b> [x](y)',
						),
					],
		closedIssues: () => [item(4, '2026-11-01T00:00:00Z', 'Done')],
		openPullRequests: () => [item(10, '2026-12-01T00:00:00Z', 'Paused PR')],
		mergedPullRequests: () => [
			pr(50, '2026-12-01T00:00:00Z', 'Part of #2'),
			pr(51, '2026-12-27T00:00:00Z', '', [3]),
		],
		quality: () => figures(80),
		findReport: () => null,
		createReport: (title, body) => (writes.push(['create', title, body]), 7),
		updateReport: (number, body) =>
			writes.push(['update', String(number), body]),
		pin: (number) => writes.push(['pin', String(number)]),
		comment: (number, body) => writes.push(['comment', String(number), body]),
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
			[pr(50, '2026-12-01T00:00:00Z', 'Summary\n\nPart of #2')],
			now,
		);
		expect(stalled.map((entry) => entry.issue.number)).toEqual([1, 2]);
		expect(stalled[1]?.last?.number).toBe(50);
		expect(stalled[0]?.last).toBeNull();
	});

	test.each(['Closes', 'Fixes', 'Refs', 'Part of'])(
		'the keyword %s counts',
		(keyword) => {
			const stalled = findStalled(
				[item(2, '2026-11-01T00:00:00Z')],
				[pr(60, '2026-12-27T00:00:00Z', `Why\n\n${keyword} #2`)],
				now,
			);
			expect(stalled).toEqual([]);
		},
	);

	test('a closing reference counts, and #2 does not match #20', () => {
		const stalled = findStalled(
			[
				item(2, '2026-11-01T00:00:00Z'),
				item(20, '2026-11-01T00:00:00Z'),
				item(21, '2026-11-01T00:00:00Z'),
			],
			[
				pr(60, '2026-12-27T00:00:00Z', 'Part of #20'),
				pr(61, '2026-12-26T00:00:00Z', '', [21]),
			],
			now,
		);
		expect(stalled.map((entry) => entry.issue.number)).toEqual([2]);
	});

	test.each([
		'Not part of #2, still blocked',
		'see other/repo#2 for the rest',
		'<a href="x">#2</a> release notes',
		'unchanged until #2',
		'Lists #2 as a gap still open',
	])('a loose mention does not count: %s', (body) => {
		const stalled = findStalled(
			[item(2, '2026-11-01T00:00:00Z')],
			[pr(60, '2026-12-27T00:00:00Z', body)],
			now,
		);
		expect(stalled.map((entry) => entry.issue.number)).toEqual([2]);
	});
});

describe('runReport', () => {
	test('creates the report once, then comments with a mention', () => {
		const { port, writes } = fakePort();
		const { body, comment } = runReport(port, { dryRun: false, now });

		expect(writes.map((write) => write[0])).toEqual([
			'create',
			'pin',
			'comment',
			'update',
		]);
		expect(writes[2]?.[1]).toBe('7');
		expect(comment).toContain('@radandevist');
		expect(comment).toContain('2 of 3 promised issues stopped, new: #1, #2');
		expect(body).toContain(
			'Checked 3 open promised issues against the last 2 merged pull requests',
		);
		expect(body).toContain(
			'[#1](https://example.test/1) Issue 1: no merged pull request among the last 2',
		);
		expect(body).toContain(
			'last merged [#50](https://example.test/pull/50) on 2026-12-01',
		);
		expect(body).not.toContain('Issue 3');
		expect(body).toContain('[#4](https://example.test/4) Done');
		expect(body).toContain('[#10](https://example.test/10) Paused PR');
		expect(body).toContain(
			'- api: complexity 80.0 (new, +20.0 from target 60), duplication 10.0 (new), functions above the cap 3 (new)',
		);
	});

	test('a title cannot notify, link or inject html', () => {
		const { body } = runReport(fakePort().port, { dryRun: true, now });
		expect(body).toContain(
			'Paused @\u200bsomeone \\<b\\>issue\\</b\\> \\[x\\](y)',
		);
	});

	test('replaces the body, compares with last week and lists only new stops in the comment', () => {
		const first = runReport(fakePort().port, {
			dryRun: true,
			now: new Date('2026-12-21T04:00:00Z'),
		});
		const { port, writes } = fakePort({
			quality: () => figures(78.5, 1),
			findReport: () => ({ number: 7, body: first.body }),
		});
		const { comment, body } = runReport(port, { dryRun: false, now });

		expect(writes.map((write) => write.slice(0, 2))).toEqual([
			['comment', '7'],
			['update', '7'],
		]);
		expect(body).toContain('complexity 78.5 (-1.5, +18.5 from target 60)');
		expect(body).toContain('functions above the cap 1 (-2)');
		expect(comment).toContain('none new');
	});

	test('a second run on the same day keeps the week-old comparison', () => {
		const first = runReport(fakePort().port, {
			dryRun: true,
			now: new Date('2026-12-21T04:00:00Z'),
		});
		const monday = runReport(
			fakePort({
				quality: () => figures(78.5),
				findReport: () => ({ number: 7, body: first.body }),
			}).port,
			{ dryRun: true, now },
		);
		const again = runReport(
			fakePort({
				quality: () => figures(77),
				findReport: () => ({ number: 7, body: monday.body }),
			}).port,
			{ dryRun: true, now },
		);
		expect(again.body).toContain('complexity 77.0 (-3.0');
	});

	test('a quality failure still writes the list, keeps the old figures and is reported', () => {
		const first = runReport(fakePort().port, {
			dryRun: true,
			now: new Date('2026-12-21T04:00:00Z'),
		});
		const { port, writes } = fakePort({
			quality: () => {
				throw new Error('coderot hash changed');
			},
			findReport: () => ({ number: 7, body: first.body }),
		});
		const outcome = runReport(port, { dryRun: false, now });

		expect(outcome.errors).toEqual([
			'quality not measured: coderot hash changed',
		]);
		expect(writes.map((write) => write[0])).toEqual(['comment', 'update']);
		expect(outcome.body).toContain('Not measured: coderot hash changed');
		expect(outcome.body).toContain('"figures":{"api"');
	});

	test('no promised issue at all fails before any write', () => {
		const { port, writes } = fakePort({ openIssues: () => [] });
		expect(() => runReport(port, { dryRun: false, now })).toThrow(
			/promised label/,
		);
		expect(writes).toEqual([]);
	});

	test.each([
		['&#64;someone', '\\&#64;someone'],
		['&commat;someone', '\\&commat;someone'],
		['\\[x\\](https://e.test)', '\\\\\\[x\\\\\\](https://e.test)'],
	])('the title %s is escaped in the stopped list', (title, shown) => {
		const { port } = fakePort({
			openIssues: (label) =>
				label === 'promised' ? [item(1, '2026-11-01T00:00:00Z', title)] : [],
		});
		expect(runReport(port, { dryRun: true, now }).body).toContain(shown);
	});

	test('the error text is escaped too', () => {
		const { port } = fakePort({
			quality: () => {
				throw new Error('@bob <b>');
			},
		});
		expect(runReport(port, { dryRun: true, now }).body).toContain(
			'Not measured: @\u200bbob \\<b\\>',
		);
	});

	test('the title is escaped in the last merged line too', () => {
		const { port } = fakePort({
			openIssues: (label) =>
				label === 'promised' ? [item(2, '2026-11-01T00:00:00Z', '&#64;x')] : [],
		});
		const { body } = runReport(port, { dryRun: true, now });
		expect(body).toContain('\\&#64;x: last merged');
	});

	test('a quality failure keeps only its Error line', () => {
		const { port } = fakePort({
			quality: () => {
				throw new Error('minified(code)\nError: boom\nmore(code)');
			},
		});
		const outcome = runReport(port, { dryRun: true, now });
		expect(outcome.errors).toEqual(['quality not measured: Error: boom']);
		expect(outcome.body).not.toContain('minified');
	});

	test('a pin failure keeps the report and is reported', () => {
		const { port, writes } = fakePort({
			pin: () => {
				throw new Error('pin refused');
			},
		});
		const outcome = runReport(port, { dryRun: false, now });

		expect(outcome.errors).toEqual(['pin failed: pin refused']);
		expect(writes.map((write) => write[0])).toEqual([
			'create',
			'comment',
			'update',
		]);
	});

	test('an existing report is not pinned again', () => {
		const { port, writes } = fakePort({
			findReport: () => ({ number: 7, body: '' }),
		});
		runReport(port, { dryRun: false, now });
		expect(writes.map((write) => write[0])).toEqual(['comment', 'update']);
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
								nodes: closes.map((n) => ({
									number: n,
									repository: {
										nameWithOwner: n === 9 ? 'other/x' : 'Org/Repo',
									},
								})),
							},
						},
					],
				},
			},
		},
	});
	const recorder = (answer: (args: string[]) => JsonValue, status = 0) => {
		const calls: string[][] = [];
		const port = ghPort(
			'org/repo',
			(args) => {
				calls.push(args);
				return { status, stdout: JSON.stringify(answer(args)), stderr: 'boom' };
			},
			() => figures(1),
		);
		return { port, calls };
	};

	test('reads merged pull requests page after page, without a cursor on page 1', () => {
		const { port, calls } = recorder((args) =>
			args.includes('after=c1') ? page(6, [], null) : page(5, [3, 9], 'c1'),
		);
		const merged = port.mergedPullRequests();

		expect(merged.map((entry) => entry.number)).toEqual([5, 6]);
		expect(merged[0]?.closes).toEqual([3]);
		// the foreign reference (other/x) is dropped
		expect(merged[0]?.closes).not.toContain(9);
		expect(calls[0]?.some((arg) => arg.startsWith('after='))).toBe(false);
	});

	test('lists by label and state', () => {
		const { port, calls } = recorder(() => []);
		port.openIssues('promised');
		port.openPullRequests('paused');
		port.closedIssues('promised', '2026-12-21');

		expect(calls[0]).toEqual(
			expect.arrayContaining([
				'issue',
				'list',
				'--label',
				'promised',
				'--state',
				'open',
				'-R',
				'org/repo',
			]),
		);
		expect(calls[1]).toEqual(
			expect.arrayContaining(['pr', 'list', '--label', 'paused']),
		);
		expect(calls[2]).toEqual(
			expect.arrayContaining([
				'--state',
				'closed',
				'--search',
				'closed:>=2026-12-21',
			]),
		);
	});

	test('only the bot-authored issue with the exact title is the report', () => {
		const rows = [
			{
				number: 1,
				title: REPORT_TITLE,
				body: 'stranger',
				author: { login: 'someone' },
			},
			{
				number: 2,
				title: 'Other',
				body: '',
				author: { login: 'github-actions' },
			},
			{
				number: 3,
				title: REPORT_TITLE,
				body: 'real',
				author: { login: 'app/github-actions' },
			},
		];
		expect(recorder(() => rows).port.findReport(REPORT_TITLE)?.number).toBe(3);
		expect(
			recorder(() => rows.slice(0, 2)).port.findReport(REPORT_TITLE),
		).toBeNull();
	});

	test('writes go through issue create, edit and comment', () => {
		const { port, calls } = recorder(() => null);
		port.updateReport(7, 'b');
		port.comment(7, 'c');

		expect(calls[0]?.slice(0, 3)).toEqual(['issue', 'edit', '7']);
		expect(calls[1]?.slice(0, 3)).toEqual(['issue', 'comment', '7']);
		port.pin(7);
		expect(calls[2]?.slice(0, 3)).toEqual(['issue', 'pin', '7']);
		expect(calls.every((args) => args.includes('org/repo'))).toBe(true);
	});

	test('a list that reaches the limit throws instead of being cut', () => {
		const rows = Array.from({ length: 1000 }, (_, index) =>
			item(index + 1, 'd'),
		);
		expect(() => recorder(() => rows).port.openIssues('promised')).toThrow(
			/cut/,
		);
	});

	test('a gh failure throws instead of reading as empty', () => {
		const { port } = recorder(() => [], 1);
		expect(() => port.openIssues('promised')).toThrow(/boom/);
	});
});

describe('cli', () => {
	test('exits 0 when everything worked', () => {
		const out: string[] = [];
		expect(cli(fakePort().port, [], (text) => out.push(text))).toBe(0);
		expect(out).toEqual([]);
	});

	test('exits 1 when the quality is not measured, and says why', () => {
		const out: string[] = [];
		const { port } = fakePort({
			quality: () => {
				throw new Error('no figures');
			},
		});
		expect(cli(port, [], (text) => out.push(text))).toBe(1);
		expect(out.join('')).toContain('quality not measured: no figures');
	});

	test('a dry run prints the body and the comment', () => {
		const out: string[] = [];
		expect(cli(fakePort().port, ['--dry-run'], (text) => out.push(text))).toBe(
			0,
		);
		expect(out.join('')).toContain('--- comment ---');
	});
});
