import { describe, expect, it } from 'vitest';

import {
	configProblems,
	gateOutcome,
	repoRoot,
	ruleProblem,
	runGate,
	type Report,
} from './react-doctor-gate.ts';

const complete: Report = {
	ok: true,
	error: null,
	projects: [{ complete: true, skippedChecks: [], scannedFileCount: 3 }],
};
const withProject = (project: Record<string, unknown>): Report => ({
	...complete,
	projects: [project],
});

describe('gateOutcome', () => {
	it('is green, accepts "nothing changed", and says what was scanned', () => {
		const out = gateOutcome(complete, 0);
		expect(out.code).toBe(0);
		expect(out.stdout.join('\n')).toContain('1 project(s), 3 file(s) scanned');
		expect(gateOutcome({ ok: true, error: null, projects: [] }, 0).code).toBe(
			0,
		);
	});

	it.each([
		['no report', null],
		['not ok', { ...complete, ok: false }],
		['no projects list', { ok: true, error: null }],
		['skipped project', { ...complete, skippedProjects: ['a'] }],
		['incomplete project', withProject({ complete: false })],
		[
			'skipped check',
			withProject({ complete: true, skippedChecks: ['dead-code'] }),
		],
	])('fails on %s', (_name, report) => {
		expect(gateOutcome(report as Report | null, 0).code).toBe(1);
	});

	it('fails on findings and when the tool was killed, printing finding help', () => {
		const findings = {
			...complete,
			diagnostics: [
				{
					filePath: 'a.tsx',
					line: 4,
					rule: 'alt-text',
					message: 'm',
					help: 'do x',
				},
			],
		};
		expect(gateOutcome(findings, 1).code).toBe(1);
		expect(gateOutcome(findings, 1).stdout.join('\n')).toContain('a.tsx:4');
		expect(gateOutcome(findings, 1).stdout.join('\n')).toContain('do x');
		expect(gateOutcome(complete, null).code).toBe(1);
	});

	it('shows the tool error and the skip reasons', () => {
		const out = gateOutcome(
			{
				ok: false,
				error: { message: 'Diff base "x" does not exist' },
				projects: [
					{ complete: false, skippedCheckReasons: { lint: 'knip crashed' } },
				],
			},
			1,
		);
		expect(out.stderr.join('\n')).toContain('Diff base "x" does not exist');
		expect(out.stderr.join('\n')).toContain('knip crashed');
	});
});

describe('ruleProblem (rules explain)', () => {
	it('accepts a live rule', () => {
		expect(
			ruleProblem('r', { stdout: '{"recommendation":"Do x"}' }),
		).toBeNull();
	});

	it('refuses an unknown and a retired rule', () => {
		expect(
			ruleProblem('r', { code: 1, stdout: '', stderr: 'Unknown rule "r".' }),
		).toContain('unknown rule');
		expect(
			ruleProblem('r', { stdout: '{"recommendation":"Retired: gone"}' }),
		).toContain('retired');
	});

	it('throws when the lookup itself fails', () => {
		expect(() =>
			ruleProblem('r', {
				code: 1,
				stdout: '',
				stderr: 'ERR_PNPM_META_FETCH_FAIL',
			}),
		).toThrow('could not read the rule names: ERR_PNPM_META_FETCH_FAIL');
	});
});

const live = () => Promise.resolve(null);
const config = (c: Record<string, unknown>) => JSON.stringify(c);

describe('configProblems', () => {
	const ok = config({
		rules: { 'react-doctor/alt-text': 'warn' },
		ignore: {
			overrides: [{ files: ['scripts/**'], rules: ['react-doctor/alt-text'] }],
		},
	});

	it('accepts a valid config and looks every distinct name up once', async () => {
		const seen: string[] = [];
		const explain = (name: string) => (seen.push(name), Promise.resolve(null));
		expect(await configProblems(ok, [], explain)).toEqual([]);
		expect(seen).toEqual(['react-doctor/alt-text']);
	});

	it.each([
		['missing file', null, []],
		['invalid JSON', '{ "rules": ', []],
		['wrong severity', config({ rules: { a: 'warning' } }), []],
		['misspelt top-level key', config({ rule: { a: 'warn' } }), []],
		['unknown ignore key', config({ ignore: { rules: ['a'] } }), []],
		['a root config.ts next to it', ok, ['doctor.config.ts']],
	])('reports %s', async (_name, text, extras) => {
		expect((await configProblems(text, extras, live)).length).toBeGreaterThan(
			0,
		);
	});

	it('reports what rules explain says, including in overrides', async () => {
		const explain = (name: string) =>
			Promise.resolve(name === 'bad' ? 'unknown rule "bad"' : null);
		const text = config({
			rules: { good: 'warn' },
			ignore: { overrides: [{ files: ['a'], rules: ['bad'] }] },
		});
		expect(await configProblems(text, [], explain)).toEqual([
			'unknown rule "bad"',
		]);
	});
});

describe('runGate', () => {
	const deps = {
		scan: () => ({ status: 0, report: complete }),
		explain: live,
		readConfigFiles: () => ({
			text: config({ rules: { a: 'warn' } }),
			extras: [] as string[],
		}),
	};

	it('always scans from the repository root (mobile changes included)', () => {
		expect(repoRoot).not.toMatch(/apps/);
	});

	it('is green on a good config and a complete scan', async () => {
		expect(await runGate([], deps)).toBe(0);
	});

	it('fails before scanning on a bad config, and once when the lookup fails', async () => {
		let scanned = false;
		const scan = () => ((scanned = true), { status: 0, report: complete });
		const broken = {
			...deps,
			scan,
			readConfigFiles: () => ({ text: '{ broken', extras: [] }),
		};
		expect(await runGate([], broken)).toBe(1);
		const down = () =>
			Promise.reject(new Error('could not read the rule names: offline'));
		expect(await runGate([], { ...deps, scan, explain: down })).toBe(1);
		expect(scanned).toBe(false);
	});

	it('fails when the scan wrote no readable report', async () => {
		expect(
			await runGate([], { ...deps, scan: () => ({ status: 0, report: null }) }),
		).toBe(1);
	});
});
