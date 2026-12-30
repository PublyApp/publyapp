import { describe, expect, it } from 'vitest';

import {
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

describe('react-doctor-gate runGate', () => {
	it('always scans from the repository root, whatever the caller folder (mobile changes included)', () => {
		const seen: { cwd?: string }[] = [];
		const code = runGate(['--scope', 'files'], (_args, options) => {
			seen.push(options);
			return { status: 0, report: JSON.stringify(complete) };
		});
		expect(code).toBe(0);
		expect(seen[0]?.cwd).toBe(repoRoot);
		expect(repoRoot).not.toMatch(/apps/);
	});

	it('fails when the report cannot be read', () => {
		expect(runGate([], () => ({ status: 0, report: 'not json' }))).toBe(1);
		expect(runGate([], () => ({ status: 0, report: null }))).toBe(1);
	});
});
