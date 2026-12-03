import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
	type Baseline,
	type CoderotSnapshot,
	assertCoderotIntegrity,
	hashPackageTree,
	assertCoverage,
	assertSnapshot,
	baseFunctions,
	baseRef,
	capVerdict,
	checkBaselineNotRaised,
	checkFunctionCap,
	checkPrSize,
	checkRatchet,
	classifyPath,
	countSizedLines,
	measureCommit,
	measureZones,
	parseBaseline,
	parseRenames,
	parseTouches,
	policyFor,
	readBaselineAt,
	renamePair,
	renamedTo,
	resolveBase,
	toBaselineZones,
} from './check-quality-ratchet.ts';

const zone = { complexityPer1k: 10, duplicationPer1k: 20 };
const baseline: Baseline = {
	functionCap: 15,
	prSizeMaxLines: 600,
	tolerancePer1k: 0.5,
	zones: {
		api: zone,
		front: zone,
		'tests-api': zone,
		'tests-front': zone,
		tooling: zone,
	},
	exceptions: [],
};

const snapshot = (
	functions: { name: string; start: number; end: number; cognitive: number }[],
	file = 'apps/api/Modules/A.cs',
): CoderotSnapshot => ({
	files: [{ path: file, blob: 'b', test: false }],
	blobs: {
		b: { sloc: 100, functions: functions.map((f) => ({ ...f, sloc: 1 })) },
	},
	clones: [
		{
			locations: [
				{ path: file, start: 1, end: 10 },
				{ path: file, start: 5, end: 14 },
			],
		},
	],
});

describe('classifyPath', () => {
	it('maps paths to zones and drops excluded files', () => {
		expect(classifyPath('apps/api/Modules/A.cs')).toBe('api');
		expect(classifyPath('apps/api/Modules/A.Spec.cs')).toBe('tests-api');
		expect(classifyPath('apps/front/src/a.test.tsx')).toBe('tests-front');
		expect(classifyPath('apps/front/src/a.tsx')).toBe('front');
		expect(classifyPath('packages/scripts-ts/src/x.ts')).toBe('tooling');
		expect(classifyPath('apps/front/scripts/guards/x.ts')).toBe('tooling');
		expect(classifyPath('apps/api/Migrations/M.cs')).toBeNull();
		expect(classifyPath('apps/front/src/routeTree.gen.ts')).toBeNull();
		expect(classifyPath('apps/api/Data/X.g.cs')).toBeNull();
		expect(classifyPath('README.md')).toBeNull();
		expect(classifyPath('apps/mobile/src/a.ts')).toBeNull();
		expect(classifyPath('packages/scripts-ts/src/a.test.ts')).toBe('tooling');
		expect(classifyPath('packages/lint-cs/A.Spec.cs')).toBe('tooling');
		expect(classifyPath('apps/api/Lib/Testing/H.cs')).toBe('tests-api');
		expect(classifyPath('apps/api/Tests/A.cs')).toBe('tests-api');
		expect(classifyPath('apps/front/deploy/a.test.ts')).toBeNull();
		expect(classifyPath('apps/front/src/__tests__/h.ts')).toBe('tests-front');
		expect(classifyPath('apps/front/e2e/a.ts')).toBe('tests-front');
	});
});

describe('measureZones', () => {
	it('sums complexity and merges overlapping clone ranges', () => {
		const m = measureZones(
			snapshot([{ name: 'f', start: 1, end: 5, cognitive: 7 }]),
		);
		expect(m.api).toEqual({ sloc: 100, cognitive: 7, duplicated: 14 });
		expect(toBaselineZones(m).api).toEqual({
			complexityPer1k: 70,
			duplicationPer1k: 140,
		});
	});
});

describe('checkRatchet', () => {
	it('passes within tolerance and fails above it', () => {
		const ok = {
			...baseline.zones,
			api: { complexityPer1k: 10.5, duplicationPer1k: 20 },
		};
		expect(checkRatchet(ok, baseline)).toEqual([]);
		const bad = {
			...baseline.zones,
			api: { complexityPer1k: 10.6, duplicationPer1k: 20 },
		};
		expect(checkRatchet(bad, baseline)).toHaveLength(1);
	});
});

describe('function cap', () => {
	const file = 'apps/api/Modules/A.cs';
	const diff = (hunk: string, path = file) =>
		parseTouches(
			`diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${hunk}\n`,
		);
	const judge = (now: number, was?: number) => {
		const head = snapshot(
			[{ name: 'f', start: 10, end: 30, cognitive: now }],
			file,
		);
		const base =
			was === undefined
				? undefined
				: snapshot([{ name: 'f', start: 10, end: 30, cognitive: was }], file);
		return checkFunctionCap(
			head,
			diff('@@ -12 +12 @@'),
			baseline,
			base ? () => base : undefined,
		);
	};

	it('flags a touched function above the cap', () => {
		const snap = snapshot([{ name: 'big', start: 10, end: 30, cognitive: 16 }]);
		expect(
			checkFunctionCap(snap, diff('@@ -12,0 +12,2 @@'), baseline),
		).toHaveLength(1);
	});

	it('caps a new function at the cap', () => {
		expect(judge(15)).toEqual([]);
		expect(judge(16)).toHaveLength(1);
		expect(judge(16)[0]).toContain('must be <= 15: split it');
	});

	it('fails a touched under-cap function that rises above the cap', () => {
		expect(judge(10, 10)).toEqual([]);
		expect(judge(15, 14)).toEqual([]);
		expect(judge(16, 10)).toHaveLength(1);
		expect(judge(16, 10)[0]).toContain('must be <= 15: split it');
		expect(judge(16, 10)[0]).toContain('(was 10)');
	});

	it('passes an above-cap function that goes strictly down', () => {
		expect(judge(30, 40)).toEqual([]);
		expect(judge(12, 40)).toEqual([]);
	});

	it('measures no base when every touched function is at or under the cap', () => {
		const snap = snapshot([{ name: 'ok', start: 10, end: 20, cognitive: 15 }]);
		let loaded = false;
		const load = () => {
			loaded = true;
			return snapshot([]);
		};
		expect(
			checkFunctionCap(snap, diff('@@ -12 +12 @@'), baseline, load),
		).toEqual([]);
		expect(loaded).toBe(false);
	});

	it('fails an above-cap function that stays equal or goes up, stating the base', () => {
		const equal = judge(40, 40);
		expect(equal).toHaveLength(1);
		expect(equal[0]).toMatch(/cognitive complexity 40 \(was 40\) > 15/);
		expect(equal[0]).toContain('must go down in every PR that touches it');
		expect(judge(41, 40)).toHaveLength(1);
	});

	it('decides each case of the rule', () => {
		expect(capVerdict(undefined, 15, 15)).toBe('ok');
		expect(capVerdict(undefined, 16, 15)).toBe('new-over-cap');
		expect(capVerdict(15, 16, 15)).toBe('new-over-cap');
		expect(capVerdict(40, 30, 15)).toBe('ok');
		expect(capVerdict(40, 40, 15)).toBe('not-lowered');
		expect(capVerdict(40, 41, 15)).toBe('not-lowered');
	});

	it('keeps the base of a renamed file through the rename map', () => {
		const moved = 'apps/api/Modules/New.cs';
		const head = snapshot(
			[{ name: 'f', start: 10, end: 30, cognitive: 30 }],
			moved,
		);
		const base = snapshot(
			[{ name: 'f', start: 10, end: 30, cognitive: 40 }],
			'apps/api/Modules/Old.cs',
		);
		expect(
			checkFunctionCap(
				head,
				diff('@@ -12 +12 @@', moved),
				baseline,
				() => base,
			),
		).toHaveLength(1);
		const renames = new Map([[moved, 'apps/api/Modules/Old.cs']]);
		expect(
			checkFunctionCap(
				head,
				diff('@@ -12 +12 @@', moved),
				baseline,
				() => base,
				renames,
			),
		).toEqual([]);
	});

	it('treats a same-name group as unmatched: occurrence order cannot identify an overload', () => {
		const head = snapshot([
			{ name: 'f', start: 10, end: 20, cognitive: 25 },
			{ name: 'f', start: 30, end: 40, cognitive: 5 },
		]);
		const base = snapshot([
			{ name: 'f', start: 10, end: 20, cognitive: 20 },
			{ name: 'f', start: 30, end: 40, cognitive: 50 },
		]);
		expect([...baseFunctions(base, file).values]).toEqual([
			['f#0', 20],
			['f#1', 50],
		]);
		// f#0 rose, but even a lowering overload has no attributable base: both count as new.
		expect(
			checkFunctionCap(head, diff('@@ -12 +12 @@'), baseline, () => base),
		).toHaveLength(1);
		const lowered = snapshot([
			{ name: 'f', start: 10, end: 20, cognitive: 25 },
			{ name: 'f', start: 30, end: 40, cognitive: 5 },
		]);
		const higher = snapshot([
			{ name: 'f', start: 10, end: 20, cognitive: 40 },
			{ name: 'f', start: 30, end: 40, cognitive: 50 },
		]);
		const errors = checkFunctionCap(
			lowered,
			diff('@@ -12 +12 @@'),
			baseline,
			() => higher,
		);
		expect(errors).toHaveLength(1);
		expect(errors[0]).toContain('must be <= 15: split it');
	});

	it('fails a new overload inserted above a higher existing one', () => {
		const head = snapshot([
			{ name: 'f', start: 5, end: 15, cognitive: 90 },
			{ name: 'f', start: 20, end: 40, cognitive: 100 },
		]);
		const base = snapshot([{ name: 'f', start: 20, end: 40, cognitive: 100 }]);
		const errors = checkFunctionCap(
			head,
			diff('@@ -7 +7 @@'),
			baseline,
			() => base,
		);
		expect(errors).toHaveLength(1);
		expect(errors[0]).toContain('must be <= 15: split it');
	});

	it('fails a >cap function moved onto a file that has a higher same-name overload', () => {
		const head = snapshot([
			{ name: 'f', start: 5, end: 15, cognitive: 150 },
			{ name: 'f', start: 20, end: 40, cognitive: 200 },
		]);
		const base = snapshot([{ name: 'f', start: 20, end: 40, cognitive: 200 }]);
		const errors = checkFunctionCap(
			head,
			diff('@@ -7 +7 @@'),
			baseline,
			() => base,
		);
		expect(errors).toHaveLength(1);
		expect(errors[0]).toContain('must be <= 15: split it');
	});

	it('judges a function in a quoted non-ASCII path', () => {
		const unicode = 'apps/api/Modules/Café.cs';
		const head = snapshot(
			[{ name: 'big', start: 10, end: 30, cognitive: 40 }],
			unicode,
		);
		const diff =
			'diff --git "a/apps/api/Modules/Caf\\303\\251.cs" "b/apps/api/Modules/Caf\\303\\251.cs"\n' +
			'--- "a/apps/api/Modules/Caf\\303\\251.cs"\n' +
			'+++ "b/apps/api/Modules/Caf\\303\\251.cs"\n' +
			'@@ -12 +12 @@\n';
		expect(checkFunctionCap(head, parseTouches(diff), baseline)).toHaveLength(
			1,
		);
	});

	it('judges a function in a quoted path with a raw emoji', () => {
		const emoji = 'apps/api/Modules/"🚀".cs';
		const head = snapshot(
			[{ name: 'big', start: 10, end: 30, cognitive: 40 }],
			emoji,
		);
		const diff =
			'diff --git "a/apps/api/Modules/\\"🚀\\".cs" "b/apps/api/Modules/\\"🚀\\".cs"\n' +
			'--- "a/apps/api/Modules/\\"🚀\\".cs"\n' +
			'+++ "b/apps/api/Modules/\\"🚀\\".cs"\n' +
			'@@ -12 +12 @@\n';
		expect(checkFunctionCap(head, parseTouches(diff), baseline)).toHaveLength(
			1,
		);
	});

	it('judges a function in a path containing a space', () => {
		const spaced = 'apps/api/Modules/A B.cs';
		const head = snapshot(
			[{ name: 'big', start: 10, end: 30, cognitive: 40 }],
			spaced,
		);
		const diff =
			'diff --git a/apps/api/Modules/A B.cs b/apps/api/Modules/A B.cs\n' +
			'--- a/apps/api/Modules/A B.cs\t\n' +
			'+++ b/apps/api/Modules/A B.cs\t\n' +
			'@@ -12 +12 @@\n';
		expect(checkFunctionCap(head, parseTouches(diff), baseline)).toHaveLength(
			1,
		);
	});

	it('fails closed on a diff header path it cannot decode', () => {
		expect(parseTouches('+++ b/apps/api/A.cs\n').size).toBe(1);
		expect(() => parseTouches('+++ apps/api/A.cs\n')).toThrow(/cannot parse/);
		expect(() => parseTouches('+++ "b/bad\\q.cs"\n')).toThrow(/cannot decode/);
		expect(() => parseTouches('+++ "b/apps/api/A.cs" trailing\n')).toThrow(
			/cannot parse/,
		);
	});

	it('does not mistake an added line starting with +++ for a file header', () => {
		const diff =
			'diff --git a/apps/api/A.cs b/apps/api/A.cs\n' +
			'--- a/apps/api/A.cs\n' +
			'+++ b/apps/api/A.cs\n' +
			'@@ -1 +1 @@\n' +
			'--- old\n' +
			'+++ not a header\n';
		expect([...parseTouches(diff).keys()]).toEqual(['apps/api/A.cs']);
	});

	it('never lets a waiver cover a new or ambiguous function', () => {
		const waived: Baseline = {
			...baseline,
			exceptions: [
				{ path: 'apps/api/Modules/A.cs', name: 'f', reason: 'legacy' },
			],
		};
		const overloaded = snapshot([
			{ name: 'f', start: 5, end: 15, cognitive: 80 },
			{ name: 'f', start: 20, end: 40, cognitive: 20 },
		]);
		const base = snapshot([{ name: 'f', start: 20, end: 40, cognitive: 20 }]);
		const errors = checkFunctionCap(
			overloaded,
			diff('@@ -7 +7 @@'),
			waived,
			() => base,
		);
		expect(errors).toHaveLength(1);
		expect(errors[0]).toContain('must be <= 15: split it');
		const added = snapshot([{ name: 'f', start: 10, end: 30, cognitive: 40 }]);
		expect(checkFunctionCap(added, diff('@@ -12 +12 @@'), waived)).toHaveLength(
			1,
		);
	});

	it('keeps silencing an identified above-cap function', () => {
		const waived: Baseline = {
			...baseline,
			exceptions: [
				{ path: 'apps/api/Modules/A.cs', name: 'f', reason: 'legacy' },
			],
		};
		const head = snapshot([{ name: 'f', start: 10, end: 30, cognitive: 40 }]);
		const base = snapshot([{ name: 'f', start: 10, end: 30, cognitive: 42 }]);
		expect(
			checkFunctionCap(head, diff('@@ -12 +12 @@'), waived, () => base),
		).toEqual([]);
	});

	it('treats an unmeasured base file as no base', () => {
		const head = snapshot([{ name: 'f', start: 10, end: 30, cognitive: 40 }]);
		const base = snapshot([{ name: 'f', start: 10, end: 30, cognitive: 50 }]);
		base.blobs.b.unmeasuredFunctions = 1;
		expect(
			checkFunctionCap(head, diff('@@ -12 +12 @@'), baseline, () => base),
		).toHaveLength(1);
	});

	it('treats a renamed function as new: its name is its identity', () => {
		const head = snapshot([{ name: 'f', start: 10, end: 30, cognitive: 30 }]);
		const base = snapshot([{ name: 'old', start: 10, end: 30, cognitive: 40 }]);
		const errors = checkFunctionCap(
			head,
			diff('@@ -12 +12 @@'),
			baseline,
			() => base,
		);
		expect(errors).toHaveLength(1);
		expect(errors[0]).toContain('must be <= 15: split it');
	});

	it('keeps file identity: the same name in another file is a new function', () => {
		const moved = 'apps/api/Modules/Other.cs';
		const head = snapshot(
			[{ name: 'f', start: 10, end: 30, cognitive: 30 }],
			moved,
		);
		const base = snapshot([{ name: 'f', start: 10, end: 30, cognitive: 40 }]);
		const errors = checkFunctionCap(
			head,
			diff('@@ -12 +12 @@', moved),
			baseline,
			() => base,
		);
		expect(errors).toHaveLength(1);
		expect(errors[0]).toContain('must be <= 15: split it');
	});

	it('propagates a failing base measurement instead of passing', () => {
		const snap = snapshot([{ name: 'big', start: 10, end: 30, cognitive: 16 }]);
		expect(() =>
			checkFunctionCap(snap, diff('@@ -12 +12 @@'), baseline, () => {
				throw new Error('cannot measure base');
			}),
		).toThrow('cannot measure base');
	});

	it('ignores untouched functions and cap-compliant ones', () => {
		const snap = snapshot([
			{ name: 'big', start: 10, end: 30, cognitive: 16 },
			{ name: 'ok', start: 40, end: 50, cognitive: 15 },
		]);
		expect(checkFunctionCap(snap, diff('@@ -45 +45 @@'), baseline)).toEqual([]);
		expect(checkFunctionCap(snap, diff('@@ -60 +60 @@'), baseline)).toEqual([]);
	});

	it('judges a nested function on its own, not its container', () => {
		const snap = snapshot([
			{ name: 'describe', start: 1, end: 100, cognitive: 80 },
			{ name: 'it', start: 10, end: 20, cognitive: 3 },
		]);
		expect(checkFunctionCap(snap, diff('@@ -12 +12 @@'), baseline)).toEqual([]);
		expect(
			checkFunctionCap(snap, diff('@@ -50 +50 @@'), baseline),
		).toHaveLength(1);
	});

	it('counts a pure deletion inside a function, honours exceptions', () => {
		const snap = snapshot([{ name: 'big', start: 10, end: 30, cognitive: 16 }]);
		expect(
			checkFunctionCap(snap, diff('@@ -20,2 +19,0 @@'), baseline),
		).toHaveLength(1);
		const waived = {
			...baseline,
			exceptions: [
				{ path: 'apps/api/Modules/A.cs', name: 'big', reason: 'legacy' },
			],
		};
		const base = snapshot([{ name: 'big', start: 10, end: 30, cognitive: 16 }]);
		expect(
			checkFunctionCap(snap, diff('@@ -20,2 +19,0 @@'), waived, () => base),
		).toEqual([]);
	});
});

describe('PR size', () => {
	const numstat = [
		'500\t200\tapps/api/Modules/A.cs',
		'900\t0\tapps/api/Modules/A.Spec.cs',
		'900\t0\tpnpm-lock.yaml',
		'900\t0\tapps/api/Migrations/M.cs',
		'-\t-\timage.png',
	].join('\n');

	it('ignores tests, lockfiles, migrations and binaries', () => {
		expect(countSizedLines(numstat)).toBe(500);
	});

	it('counts added lines only, never deleted ones', () => {
		expect(countSizedLines('10\t5000\tapps/front/src/a.ts')).toBe(10);
	});

	it('fails over the limit unless the owner label is present', () => {
		expect(checkPrSize(601, [], baseline)).toHaveLength(1);
		expect(checkPrSize(600, [], baseline)).toEqual([]);
		expect(checkPrSize(900, ['size-exception'], baseline)).toEqual([]);
	});
});

describe('fail closed', () => {
	const full = (): CoderotSnapshot => ({
		files: [
			{ path: 'apps/api/A.cs', blob: 'a', test: false },
			{ path: 'apps/api/A.Spec.cs', blob: 'a', test: false },
			{ path: 'apps/front/src/a.ts', blob: 'a', test: false },
			{ path: 'apps/front/src/a.test.ts', blob: 'a', test: false },
			{ path: 'packages/scripts-ts/src/a.ts', blob: 'a', test: false },
		],
		blobs: { a: { sloc: 1, functions: [] } },
		clones: [
			{
				locations: [
					{ path: 'apps/api/A.cs', start: 1, end: 5 },
					{ path: 'apps/api/A.Spec.cs', start: 1, end: 5 },
				],
			},
		],
	});

	it('accepts a complete snapshot', () => {
		expect(() => assertSnapshot(full())).not.toThrow();
	});

	it('rejects empty, clone-less, missing-blob and unparsed snapshots', () => {
		expect(() => assertSnapshot({ ...full(), files: [] })).toThrow();
		expect(() => assertSnapshot({ ...full(), clones: undefined })).toThrow();
		expect(() => assertSnapshot({ ...full(), clones: [] })).toThrow(
			/valid clone/,
		);
		expect(() =>
			assertSnapshot({ ...full(), clones: [{ locations: [] }] }),
		).toThrow(/valid clone/);
		expect(() => assertSnapshot({ ...full(), blobs: {} })).toThrow(
			/fully measure/,
		);
		const unparsed = full();
		unparsed.blobs.a = { sloc: 1, functions: [], parsed: false };
		expect(() => assertSnapshot(unparsed)).toThrow();
		const nan = full();
		nan.blobs.a = {
			sloc: 1,
			functions: [{ name: 'f', start: 1, end: 2, cognitive: Number.NaN }],
		};
		expect(() => assertSnapshot(nan)).toThrow(/fully measure/);
		const badFn = (
			fn: { start: number; end: number; cognitive: number },
			sloc = 5,
		) => {
			const snap = full();
			snap.blobs.a = { sloc, functions: [{ name: 'f', ...fn }] };
			return snap;
		};
		expect(() =>
			assertSnapshot(badFn({ start: Number.NaN, end: 2, cognitive: 1 })),
		).toThrow(/fully measure/);
		expect(() =>
			assertSnapshot(badFn({ start: 5, end: 2, cognitive: 1 })),
		).toThrow(/fully measure/);
		expect(() =>
			assertSnapshot(badFn({ start: 1, end: 2, cognitive: -1 })),
		).toThrow(/fully measure/);
		expect(() =>
			assertSnapshot(badFn({ start: 1, end: 2, cognitive: 1 }, 0)),
		).toThrow(/fully measure/);
		const partial = full();
		partial.blobs.a = { sloc: 1, functions: [], unmeasuredFunctions: 2 };
		expect(() => assertSnapshot(partial)).toThrow();
	});

	it('validates every clone location against the scan', () => {
		const at = (path: string, start: number, end: number) => ({
			path,
			start,
			end,
		});
		const a = at('apps/api/A.cs', 1, 5);
		const ok = [{ locations: [a, at('apps/api/A.Spec.cs', 1, 5)] }];
		const stray = [...ok, { locations: [a, at('apps/api/Missing.cs', 1, 5)] }];
		const backwards = [...ok, { locations: [a, at('apps/api/A.cs', 9, 2)] }];
		const single = [{ locations: [a] }];
		expect(() => assertSnapshot({ ...full(), clones: ok })).not.toThrow();
		expect(() => assertSnapshot({ ...full(), clones: stray })).toThrow(
			/location/,
		);
		expect(() => assertSnapshot({ ...full(), clones: backwards })).toThrow(
			/location/,
		);
		expect(() => assertSnapshot({ ...full(), clones: single })).toThrow(
			/valid clone/,
		);
	});
});

describe('baseline cannot rise', () => {
	it('fails when any value, tolerance or exception rises', () => {
		const raised = {
			...baseline,
			zones: { ...baseline.zones, api: { ...zone, complexityPer1k: 11 } },
		};
		expect(checkBaselineNotRaised(baseline, raised, [])).toHaveLength(1);
		expect(
			checkBaselineNotRaised(baseline, { ...baseline, functionCap: 16 }, []),
		).toHaveLength(1);
		const waived = {
			...baseline,
			exceptions: [{ path: 'a', name: 'b', reason: 'r' }],
		};
		expect(checkBaselineNotRaised(baseline, waived, [])).toHaveLength(1);
	});

	it('allows lowering, an owner-labelled bootstrap, and the owner label', () => {
		const lowered = {
			...baseline,
			zones: { ...baseline.zones, api: { ...zone, complexityPer1k: 5 } },
		};
		expect(checkBaselineNotRaised(baseline, lowered, [])).toEqual([]);
		expect(
			checkBaselineNotRaised(null, baseline, ['quality-baseline-exception']),
		).toEqual([]);
		const raised = { ...baseline, functionCap: 20 };
		expect(
			checkBaselineNotRaised(baseline, raised, ['quality-baseline-exception']),
		).toEqual([]);
	});
});

describe('renames', () => {
	it('keeps the new path of a rename and counts a pure move as 0', () => {
		expect(renamedTo('a/{old => new}/x.ts')).toBe('a/new/x.ts');
		expect(renamedTo('old.ts => new.ts')).toBe('new.ts');
		expect(countSizedLines('0\t0\tapps/front/scripts/{a.mts => a.ts}')).toBe(0);
		expect(countSizedLines('3\t1\tapps/api/{Old => New}/A.cs')).toBe(3);
	});

	it('parses both sides of a rename from numstat', () => {
		expect(renamePair('dir/{a.ts => b.ts}')).toEqual(['dir/a.ts', 'dir/b.ts']);
		expect([...parseRenames('0\t0\tapps/api/{Old => New}/A.cs')]).toEqual([
			['apps/api/New/A.cs', 'apps/api/Old/A.cs'],
		]);
		expect(parseRenames('3\t1\tapps/api/A.cs').size).toBe(0);
	});

	it('gives a pure rename no touched lines', () => {
		const diff =
			'diff --git a/apps/api/A.cs b/apps/api/B.cs\nsimilarity index 100%\nrename from apps/api/A.cs\nrename to apps/api/B.cs\n';
		expect(parseTouches(diff).size).toBe(0);
	});
});

describe('baseline schema and coverage', () => {
	const text = JSON.stringify(baseline);

	it('accepts a valid baseline', () => {
		expect(parseBaseline(text)).toEqual(baseline);
	});

	it('rejects quoted, deleted or mistyped thresholds and anonymous waivers', () => {
		const front = '"front":{"complexityPer1k":10,"duplicationPer1k":20},';
		const bad: [string, string][] = [
			['"tolerancePer1k":0.5', '"tolerancePer1k":"0.5"'],
			['"functionCap":15,', ''],
			['"complexityPer1k":10', '"complexityPer1k":"10"'],
			[front, ''],
			['"exceptions":[]', '"exceptions":null'],
			[
				'"exceptions":[]',
				'"exceptions":[{"path":"a","name":"<anonymous>","reason":"r"}]',
			],
		];
		for (const [from, to] of bad) {
			expect(text).toContain(from);
			expect(() => parseBaseline(text.replace(from, to))).toThrow(/invalid/);
		}
	});

	it('requires the owner label to introduce the baseline', () => {
		expect(checkBaselineNotRaised(null, baseline, [])).toHaveLength(1);
	});

	it('fails when a judged tracked file is missing from the scan', () => {
		const snap: CoderotSnapshot = {
			files: [{ path: 'apps/api/A.cs', blob: 'a', test: false }],
			blobs: {},
			clones: [],
		};
		expect(() =>
			assertCoverage(['apps/api/A.cs', 'README.md'], snap),
		).not.toThrow();
		expect(() =>
			assertCoverage(['apps/api/A.cs', 'apps/api/B.cs'], snap),
		).toThrow(/B\.cs/);
		expect(() =>
			assertCoverage(['apps/api/A.cs', 'apps/api/Modules/Café.cs'], snap),
		).toThrow(/Café\.cs/);
	});
});

describe('owner controls, base and size scope', () => {
	it('takes the base from the event, not a hardcoded develop', () => {
		expect(baseRef({ pull_request: { base: { sha: 'abc' } } })).toBe('abc');
		expect(baseRef({ merge_group: { base_sha: 'def' } })).toBe('def');
		expect(baseRef({})).toBe('origin/develop');
	});

	it('exempts generated or derived files from the size budget', () => {
		const stat = (f: string) => '700\t0\tpackages/scripts-ts/src/' + f;
		expect(countSizedLines(stat('reason-guard-ref.json'))).toBe(0);
		expect(countSizedLines(stat('ci-gate-manifest.json'))).toBe(700);
		expect(countSizedLines(stat('other.ts'))).toBe(700);
	});

	it('ignores deleted files when parsing touches', () => {
		const diff = '--- a/x.ts\n+++ /dev/null\n@@ -1,3 +0,0 @@\n';
		expect(parseTouches(diff).size).toBe(0);
	});
});

describe('resolveBase on a pull_request checkout', () => {
	const git = (cwd: string, ...args: string[]) => {
		const r = spawnSync(
			'git',
			[
				'-c',
				'user.name=t',
				'-c',
				'user.email=t@t',
				'-c',
				'commit.gpgsign=false',
				...args,
			],
			{ cwd, encoding: 'utf8' },
		);
		if (r.status !== 0) {
			throw new Error(r.stderr);
		}
		return r.stdout.trim();
	};
	const write = (cwd: string, file: string, body: string) =>
		fs.writeFileSync(path.join(cwd, file), body);
	const lines = (n: number, tag: string) =>
		Array.from({ length: n }, (_, i) => `export const ${tag}${i} = ${i};`).join(
			'\n',
		) + '\n';
	const commit = (cwd: string, message: string) => {
		git(cwd, 'add', '-A');
		git(cwd, 'commit', '-q', '-m', message);
		return git(cwd, 'rev-parse', 'HEAD');
	};
	const sized = (cwd: string, base: string) =>
		countSizedLines(git(cwd, 'diff', '--numstat', '-M', base, 'HEAD'));
	const init = () => fs.mkdtempSync(path.join(os.tmpdir(), 'qr-base-'));

	it('counts only the PR lines when base.sha is stale and HEAD is the merge checkout', () => {
		const dir = init();
		try {
			delete process.env.QUALITY_BASE;
			git(dir, 'init', '-q', '-b', 'develop');
			write(dir, 'base.ts', 'export const base = 1;\n');
			const staleBase = commit(dir, 'base');
			write(dir, 'merged.ts', lines(719, 'm'));
			const developTip = commit(dir, 'merged elsewhere');
			git(dir, 'checkout', '-q', '-b', 'pr', staleBase);
			write(dir, 'pr.ts', lines(591, 'p'));
			const prHead = commit(dir, 'pr');
			git(dir, 'checkout', '-q', 'develop');
			git(dir, 'merge', '--no-ff', '-q', '-m', 'Merge pr into develop', 'pr');
			const event = {
				pull_request: { base: { sha: staleBase }, head: { sha: prHead } },
			};
			expect(sized(dir, staleBase)).toBe(1310);
			expect(resolveBase(event, dir)).toBe(developTip);
			expect(sized(dir, resolveBase(event, dir))).toBe(591);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	it('keeps the merge-base against base.sha when HEAD is not a merge commit', () => {
		const dir = init();
		try {
			delete process.env.QUALITY_BASE;
			git(dir, 'init', '-q', '-b', 'develop');
			write(dir, 'base.ts', 'export const base = 1;\n');
			const staleBase = commit(dir, 'base');
			write(dir, 'merged.ts', lines(719, 'm'));
			commit(dir, 'merged elsewhere');
			git(dir, 'checkout', '-q', '-b', 'pr', staleBase);
			write(dir, 'pr.ts', lines(591, 'p'));
			const prHead = commit(dir, 'pr');
			expect(
				resolveBase(
					{
						pull_request: { base: { sha: staleBase }, head: { sha: prHead } },
					},
					dir,
				),
			).toBe(staleBase);
			expect(sized(dir, staleBase)).toBe(591);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	it('does not trust HEAD^1 when HEAD^2 is not the PR head', () => {
		const dir = init();
		try {
			delete process.env.QUALITY_BASE;
			git(dir, 'init', '-q', '-b', 'develop');
			write(dir, 'base.ts', 'export const base = 1;\n');
			const staleBase = commit(dir, 'base');
			write(dir, 'merged.ts', lines(20, 'd'));
			const developTip = commit(dir, 'merged elsewhere');
			git(dir, 'checkout', '-q', '-b', 'pr', staleBase);
			write(dir, 'pr.ts', lines(500, 'p'));
			commit(dir, 'pr work');
			git(
				dir,
				'merge',
				'--no-ff',
				'-q',
				'-m',
				'Merge develop into pr',
				'develop',
			);
			const prHead = git(dir, 'rev-parse', 'HEAD');
			const event = {
				pull_request: { base: { sha: staleBase }, head: { sha: prHead } },
			};
			expect(resolveBase(event, dir)).toBe(staleBase);
			expect(resolveBase(event, dir)).not.toBe(developTip);
			expect(sized(dir, resolveBase(event, dir))).toBe(520);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	it('uses HEAD^1 for a stacked base branch', () => {
		const dir = init();
		try {
			delete process.env.QUALITY_BASE;
			git(dir, 'init', '-q', '-b', 'develop');
			write(dir, 'base.ts', 'export const base = 1;\n');
			commit(dir, 'base');
			git(dir, 'checkout', '-q', '-b', 'feat-a');
			write(dir, 'a.ts', lines(50, 'a'));
			const stackedBase = commit(dir, 'feat a');
			git(dir, 'checkout', '-q', '-b', 'feat-b');
			write(dir, 'b.ts', lines(30, 'b'));
			const prHead = commit(dir, 'feat b');
			git(dir, 'checkout', '-q', 'feat-a');
			git(dir, 'merge', '--no-ff', '-q', '-m', 'Merge feat-b', 'feat-b');
			const event = {
				pull_request: { base: { sha: stackedBase }, head: { sha: prHead } },
			};
			expect(resolveBase(event, dir)).toBe(stackedBase);
			expect(sized(dir, stackedBase)).toBe(30);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	it('keeps the merge-base when the event is a merge_group', () => {
		const dir = init();
		try {
			delete process.env.QUALITY_BASE;
			git(dir, 'init', '-q', '-b', 'develop');
			write(dir, 'base.ts', 'export const base = 1;\n');
			const baseSha = commit(dir, 'base');
			git(dir, 'checkout', '-q', '-b', 'pr');
			write(dir, 'pr.ts', lines(5, 'p'));
			commit(dir, 'pr');
			git(dir, 'checkout', '-q', 'develop');
			git(dir, 'merge', '--no-ff', '-q', '-m', 'Merge pr', 'pr');
			expect(resolveBase({ merge_group: { base_sha: baseSha } }, dir)).toBe(
				baseSha,
			);
			expect(policyFor('merge_group').size).toBe(false);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	it('throws when the base cannot be resolved', () => {
		const dir = init();
		try {
			delete process.env.QUALITY_BASE;
			git(dir, 'init', '-q', '-b', 'develop');
			write(dir, 'base.ts', 'export const base = 1;\n');
			commit(dir, 'base');
			expect(() =>
				resolveBase({ pull_request: { base: { sha: 'deadbeef' } } }, dir),
			).toThrow(/merge-base/);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	it('still honours QUALITY_BASE without touching git', () => {
		process.env.QUALITY_BASE = 'origin/develop';
		try {
			expect(
				resolveBase(
					{ pull_request: { base: { sha: 'deadbeef' } } },
					os.tmpdir(),
				),
			).toBe('origin/develop');
		} finally {
			delete process.env.QUALITY_BASE;
		}
	});
});

describe('readBaselineAt', () => {
	const git = (cwd: string, ...args: string[]) =>
		spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
			cwd,
		});

	it('returns null for an absent file, parses a present one, throws on an unreadable base', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qr-'));
		try {
			git(dir, 'init', '-q');
			git(dir, 'commit', '-q', '--allow-empty', '-m', 'a');
			expect(readBaselineAt('HEAD', dir)).toBeNull();
			const rel = 'packages/scripts-ts/src/quality-baseline.json';
			fs.mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true });
			fs.writeFileSync(path.join(dir, rel), JSON.stringify(baseline));
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'b');
			expect(readBaselineAt('HEAD', dir)).toEqual(baseline);
			expect(() => readBaselineAt('deadbeef', dir)).toThrow(/cannot read/);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe('remaining failure modes', () => {
	it('flags a function when a pure deletion removes its last line', () => {
		const snap = snapshot([{ name: 'big', start: 10, end: 29, cognitive: 16 }]);
		const diff =
			'diff --git a/apps/api/Modules/A.cs b/apps/api/Modules/A.cs\n+++ b/apps/api/Modules/A.cs\n@@ -30 +29,0 @@\n';
		expect(checkFunctionCap(snap, parseTouches(diff), baseline)).toHaveLength(
			1,
		);
	});

	it('fails the ratchet on NaN measures', () => {
		const nan = {
			...baseline.zones,
			api: { complexityPer1k: Number.NaN, duplicationPer1k: 1 },
		};
		expect(checkRatchet(nan, baseline)).toHaveLength(1);
	});

	it('detects a raised tolerance or size limit', () => {
		expect(
			checkBaselineNotRaised(baseline, { ...baseline, tolerancePer1k: 1 }, []),
		).toHaveLength(1);
		expect(
			checkBaselineNotRaised(
				baseline,
				{ ...baseline, prSizeMaxLines: 900 },
				[],
			),
		).toHaveLength(1);
	});

	it('checks the baseline on PRs and in the queue, size on PRs and locally', () => {
		expect(policyFor('pull_request')).toEqual({ baseline: true, size: true });
		expect(policyFor('merge_group')).toEqual({ baseline: true, size: false });
		expect(policyFor(undefined)).toEqual({ baseline: false, size: true });
	});

	it('reads the baseline at the given tip and throws on a corrupt tree', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qr-'));
		const git = (...a: string[]) =>
			spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], {
				cwd: dir,
				encoding: 'utf8',
			});
		const rel = 'packages/scripts-ts/src/quality-baseline.json';
		const commit = (b: Baseline) => {
			fs.mkdirSync(path.join(dir, path.dirname(rel)), { recursive: true });
			fs.writeFileSync(path.join(dir, rel), JSON.stringify(b));
			git('add', '-A');
			git('commit', '-q', '-m', 'c');
		};
		try {
			git('init', '-q');
			commit({ ...baseline, functionCap: 20 });
			commit({ ...baseline, functionCap: 12 });
			expect(readBaselineAt('HEAD', dir)?.functionCap).toBe(12);
			expect(readBaselineAt('HEAD~1', dir)?.functionCap).toBe(20);
			const tree = git('rev-parse', 'HEAD^{tree}').stdout.trim();
			fs.rmSync(
				path.join(dir, '.git/objects', tree.slice(0, 2), tree.slice(2)),
				{ force: true },
			);
			expect(() => readBaselineAt('HEAD', dir)).toThrow(/cannot read/);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe('owner approval, waivers and trivial deletions', () => {
	it('lets a raise land unlabelled when the owner recorded it, and only that raise', () => {
		const raised = { ...baseline, functionCap: 20 };
		const approved = { ...raised, ownerApproved: ['functionCap=20'] };
		expect(checkBaselineNotRaised(baseline, approved, [])).toEqual([]);
		expect(
			checkBaselineNotRaised(baseline, { ...approved, tolerancePer1k: 2 }, []),
		).toHaveLength(1);
		expect(checkBaselineNotRaised(baseline, raised, [])).toHaveLength(1);
	});

	it('ignores an approval that was already on the base', () => {
		const was = {
			...baseline,
			functionCap: 20,
			ownerApproved: ['functionCap=25'],
		};
		const later = { ...was, functionCap: 25 };
		expect(checkBaselineNotRaised(was, later, [])).toHaveLength(1);
	});

	it('requires a named waiver and string approvals', () => {
		const text = JSON.stringify(baseline);
		const waiver = '"exceptions":[{"path":"a","name":"","reason":"r"}]';
		expect(() =>
			parseBaseline(text.replace('"exceptions":[]', waiver)),
		).toThrow(/invalid/);
		expect(() =>
			parseBaseline(
				text.replace('"exceptions":[]', '"exceptions":[],"ownerApproved":[1]'),
			),
		).toThrow(/invalid/);
	});

	it('does not flag a function for a deleted blank or comment line at its edge', () => {
		const snap = snapshot([{ name: 'big', start: 10, end: 29, cognitive: 16 }]);
		const head =
			'diff --git a/apps/api/Modules/A.cs b/apps/api/Modules/A.cs\n+++ b/apps/api/Modules/A.cs\n@@ -30 +29,0 @@\n';
		expect(
			checkFunctionCap(snap, parseTouches(head + '-\n'), baseline),
		).toEqual([]);
		expect(
			checkFunctionCap(snap, parseTouches(head + '-  // old\n'), baseline),
		).toEqual([]);
		expect(
			checkFunctionCap(snap, parseTouches(head + '-  doIt();\n'), baseline),
		).toHaveLength(1);
	});
});

describe('measurement tool pin', () => {
	it('accepts the installed pinned build', () => {
		expect(() => assertCoderotIntegrity()).not.toThrow();
	});

	it('measures a base commit in a throwaway worktree', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qr-commit-'));
		const git = (...args: string[]) => {
			const r = spawnSync(
				'git',
				[
					'-c',
					'user.name=t',
					'-c',
					'user.email=t@t',
					'-c',
					'commit.gpgsign=false',
					...args,
				],
				{ cwd: dir, encoding: 'utf8' },
			);
			if (r.status !== 0) {
				throw new Error(r.stderr);
			}
		};
		const commit = (body: string) => {
			fs.writeFileSync(path.join(dir, 'a.ts'), body);
			git('add', '-A');
			git('commit', '-q', '-m', 'c');
		};
		try {
			git('init', '-q');
			commit(
				'export const f = (a: number) => {\n\tif (a > 1) { return 1; }\n\tif (a > 2) { return 2; }\n\treturn 0;\n};\n',
			);
			commit('export const f = (a: number) => a;\n');
			const base = measureCommit('HEAD~1', dir);
			expect(
				base.blobs[base.files[0].blob].functions.map((fn) => [
					fn.name,
					fn.cognitive,
				]),
			).toEqual([['f', 2]]);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	it('cleans up its throwaway worktree when the base cannot be measured', () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qr-commit-'));
		const tempDirs = () =>
			new Set(
				fs
					.readdirSync(os.tmpdir())
					.filter((name) => name.startsWith('quality-base-')),
			);
		try {
			spawnSync('git', ['init', '-q'], { cwd: dir });
			const before = tempDirs();
			expect(() => measureCommit('no-such-revision', dir)).toThrow();
			expect([...tempDirs()].filter((name) => !before.has(name))).toEqual([]);
			const list = spawnSync('git', ['worktree', 'list', '--porcelain'], {
				cwd: dir,
				encoding: 'utf8',
			});
			expect(list.stdout).not.toContain('quality-base-');
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	const withTool = (check: (dir: string) => void) => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qr-tool-'));
		try {
			fs.mkdirSync(path.join(dir, 'dist'));
			fs.writeFileSync(path.join(dir, 'package.json'), '{"version":"1.5.0"}');
			fs.writeFileSync(path.join(dir, 'dist/coderot.js'), 'console.log(1)');
			check(dir);
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	};

	it('rejects a build whose bytes differ from the pin', () => {
		withTool((dir) => {
			expect(() => assertCoderotIntegrity(dir)).toThrow(/pinned 1\.5\.0 build/);
		});
	});

	it('hashes an added file', () => {
		withTool((dir) => {
			const before = hashPackageTree(dir);
			fs.writeFileSync(path.join(dir, 'dist/extra.wasm'), '0');
			expect(hashPackageTree(dir)).not.toBe(before);
		});
	});

	it('skips only node_modules/.bin', () => {
		withTool((dir) => {
			const before = hashPackageTree(dir);
			fs.mkdirSync(path.join(dir, 'node_modules/.bin'), { recursive: true });
			fs.writeFileSync(path.join(dir, 'node_modules/.bin/shim'), 'x');
			expect(hashPackageTree(dir)).toBe(before);
		});
	});

	it('hashes a nested node_modules dependency', () => {
		withTool((dir) => {
			const before = hashPackageTree(dir);
			fs.mkdirSync(path.join(dir, 'node_modules/zod'), { recursive: true });
			fs.writeFileSync(path.join(dir, 'node_modules/zod/index.js'), 'x');
			expect(hashPackageTree(dir)).not.toBe(before);
		});
	});
});
