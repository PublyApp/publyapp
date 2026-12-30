import { describe, expect, it } from 'vitest';

import {
	configProblems,
	gateOutcome,
	incompleteReason,
	repoRoot,
	runGate,
	type Report,
} from './react-doctor-gate.ts';

const complete: Report = {
	ok: true,
	error: null,
	projects: [{ complete: true, skippedChecks: [], scannedFileCount: 3 }],
};

describe('react-doctor-gate incompleteReason', () => {
	it('accepts a complete report and an empty project list (nothing changed)', () => {
		expect(incompleteReason(complete)).toBeNull();
		expect(
			incompleteReason({ ok: true, error: null, projects: [] }),
		).toBeNull();
	});

	it.each([
		['null', null],
		['not ok', { ...complete, ok: false }],
		['error set', { ...complete, error: { message: 'boom' } }],
		['no projects list', { ok: true, error: null }],
		['skipped project', { ...complete, skippedProjects: ['a'] }],
		[
			'incomplete project',
			{ ...complete, projects: [{ complete: false, skippedChecks: [] }] },
		],
		[
			'skipped check',
			{
				...complete,
				projects: [{ complete: true, skippedChecks: ['dead-code'] }],
			},
		],
	])('rejects %s', (_name, report) => {
		expect(incompleteReason(report as Report | null)).not.toBeNull();
	});
});

describe('react-doctor-gate gateOutcome', () => {
	it('is green and says what was scanned', () => {
		const out = gateOutcome(complete, 0);
		expect(out.code).toBe(0);
		expect(out.stdout.join('\n')).toContain('1 project(s), 3 file(s) scanned');
	});

	it('fails on findings (child exit 1) and prints them with their help', () => {
		const report: Report = {
			...complete,
			diagnostics: [
				{
					filePath: 'a.tsx',
					line: 4,
					rule: 'alt-text',
					severity: 'error',
					message: 'm',
					help: 'do x',
				},
			],
		};
		const out = gateOutcome(report, 1);
		expect(out.code).toBe(1);
		expect(out.stdout.join('\n')).toContain('a.tsx:4');
		expect(out.stdout.join('\n')).toContain('do x');
	});

	it('fails when the child was killed (no exit status)', () => {
		expect(gateOutcome(complete, null).code).toBe(1);
	});

	it('fails with no report and shows the tool message when there is one', () => {
		expect(gateOutcome(null, 0).code).toBe(1);
		const out = gateOutcome(
			{
				ok: false,
				error: { message: 'Diff base "x" does not exist' },
				projects: [],
			},
			1,
		);
		expect(out.code).toBe(1);
		expect(out.stderr.join('\n')).toContain('Diff base "x" does not exist');
	});

	it('shows why a check was skipped', () => {
		const out = gateOutcome(
			{
				...complete,
				projects: [
					{
						complete: false,
						skippedChecks: ['dead-code'],
						skippedCheckReasons: { 'dead-code': 'knip crashed' },
					},
				],
			},
			0,
		);
		expect(out.code).toBe(1);
		expect(out.stderr.join('\n')).toContain('knip crashed');
	});
});

const known = new Set(['react-doctor/alt-text', 'react-doctor/js-early-exit']);

describe('react-doctor-gate configProblems', () => {
	const ok = JSON.stringify({
		rules: { 'react-doctor/alt-text': 'warn' },
		ignore: {
			overrides: [{ files: ['scripts/**'], rules: ['react-doctor/alt-text'] }],
		},
	});

	it('accepts a valid config', () => {
		expect(configProblems(ok, known)).toEqual([]);
	});

	it.each([
		['missing file', null],
		['invalid JSON', '{ "rules": '],
		['not an object', '[]'],
		[
			'misspelt rule',
			JSON.stringify({ rules: { 'react-doctor/alt-txt': 'warn' } }),
		],
		[
			'wrong severity',
			JSON.stringify({ rules: { 'react-doctor/alt-text': 'warning' } }),
		],
		[
			'misspelt rule in an override',
			JSON.stringify({
				ignore: { overrides: [{ files: ['a'], rules: ['react-doctor/nope'] }] },
			}),
		],
		[
			'misspelt rule in ignore.rules',
			JSON.stringify({ ignore: { rules: ['react-doctor/nope'] } }),
		],
	])('reports %s', (_name, text) => {
		expect(configProblems(text, known).length).toBeGreaterThan(0);
	});
});

const deps = {
	spawn: () => ({ status: 0, report: JSON.stringify(complete) }),
	readConfig: () =>
		JSON.stringify({ rules: { 'react-doctor/alt-text': 'warn' } }),
	listRules: () => known,
};

describe('react-doctor-gate runGate', () => {
	it('always scans from the repository root, whatever the caller folder (mobile changes included)', () => {
		const seen: { cwd?: string }[] = [];
		const code = runGate(['--scope', 'files'], {
			...deps,
			spawn: (_args, options) => {
				seen.push(options);
				return { status: 0, report: JSON.stringify(complete) };
			},
		});
		expect(code).toBe(0);
		expect(seen[0]?.cwd).toBe(repoRoot);
		expect(repoRoot).not.toMatch(/apps/);
	});

	it('fails when the report cannot be read', () => {
		const spawnWith = (report: string | null) => ({
			...deps,
			spawn: () => ({ status: 0, report }),
		});
		expect(runGate([], spawnWith('not json'))).toBe(1);
		expect(runGate([], spawnWith(null))).toBe(1);
	});

	it('fails before scanning when the config is bad, and says why', () => {
		let scanned = false;
		const code = runGate([], {
			...deps,
			readConfig: () => '{ broken',
			spawn: () => {
				scanned = true;
				return { status: 0, report: JSON.stringify(complete) };
			},
		});
		expect(code).toBe(1);
		expect(scanned).toBe(false);
	});
});
