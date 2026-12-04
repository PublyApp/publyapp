import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { repoRoot } from './repo-root.ts';

export const ZONES = [
	'api',
	'front',
	'tests-api',
	'tests-front',
	'tooling',
] as const;
export type Zone = (typeof ZONES)[number];

export type ZoneBaseline = Record<
	'complexityPer1k' | 'duplicationPer1k',
	number
>;
/** Owner-only controls: constants here (CODEOWNED), never read from the PR-editable baseline. */
export const SIZE_LABEL = 'size-exception';
export const OWNER_LABEL = 'quality-baseline-exception';

export interface Baseline {
	functionCap: number;
	prSizeMaxLines: number;
	tolerancePer1k: number;
	zones: Record<Zone, ZoneBaseline>;
	exceptions: { path: string; name: string; reason: string }[];
	/** Raises the owner approved, reviewed through CODEOWNERS: `<key>=<new value>` or `exception:<path>::<name>`. */
	ownerApproved?: string[];
}

/** Strict schema: a quoted, deleted or mistyped threshold must fail, never silently disable a check. */
export const parseBaseline = (text: string): Baseline => {
	const b = JSON.parse(text);
	const nums = [b.functionCap, b.prSizeMaxLines, b.tolerancePer1k];
	for (const z of ZONES) {
		nums.push(b.zones?.[z]?.complexityPer1k, b.zones?.[z]?.duplicationPer1k);
	}
	const namedWaivers = (w: Baseline['exceptions'] | undefined) =>
		Array.isArray(w) &&
		w.every((e) => e.path && e.name && e.reason && e.name !== '<anonymous>');
	const approvals = b.ownerApproved ?? [];
	const strings =
		Array.isArray(approvals) &&
		approvals.every((a: string) => typeof a === 'string');
	if (!nums.every(Number.isFinite) || !namedWaivers(b.exceptions) || !strings) {
		throw new Error(
			'quality-baseline.json is invalid: numbers, all zones and named waivers are required',
		);
	}
	return b;
};

export interface CoderotFunction {
	name: string;
	start: number;
	end: number;
	cognitive: number;
}
export interface CoderotBlob {
	parsed?: boolean;
	unmeasuredFunctions?: number;
	sloc: number;
	functions: CoderotFunction[];
}
interface CloneLocation {
	path: string;
	start: number;
	end: number;
}
export interface CoderotSnapshot {
	files: { path: string; blob: string; test: boolean }[];
	blobs: Record<string, CoderotBlob>;
	clones?: { locations: CloneLocation[] }[];
}

const here = path.dirname(fileURLToPath(import.meta.url));
const baselinePath = path.join(here, 'quality-baseline.json');
/**
 * The measurement tool is pinned by version AND by one SHA-256 over every file of the installed package (sorted
 * relative paths + bytes; only pnpm's machine-specific node_modules/.bin shims are skipped): entry, Roslyn
 * components and wasm cannot be swapped. Its dependency closure (zod, yaml, oxc-parser, web-tree-sitter, jscpd)
 * lives outside the package and is pinned through the CODEOWNED root package.json, pnpm-workspace.yaml,
 * pnpm-lock.yaml and patches/. To bump: change package.json and these two constants together.
 */
export const CODEROT_VERSION = '1.5.0';
export const CODEROT_TREE_SHA256 =
	'87c39d527df121ed4f84227529715ca1e8a47f29ac1ecb2053d00753f0f8b152';
const coderotDir = path.resolve(here, '../node_modules/@coderot-ai/cli');
const coderotBin = path.join(coderotDir, 'dist/coderot.js');

const packageFiles = (dir: string, rel = ''): string[] =>
	fs
		.readdirSync(path.join(dir, rel), { withFileTypes: true })
		.filter((e) => rel + e.name !== 'node_modules/.bin')
		.flatMap((e) =>
			e.isDirectory() ? packageFiles(dir, rel + e.name + '/') : [rel + e.name],
		)
		.sort();

export const hashPackageTree = (dir: string): string => {
	const hash = createHash('sha256');
	for (const rel of packageFiles(dir)) {
		hash.update(rel + '\0').update(fs.readFileSync(path.join(dir, rel)));
		hash.update('\0');
	}
	return hash.digest('hex');
};

export const assertCoderotIntegrity = (dir = coderotDir): void => {
	const manifest = JSON.parse(
		fs.readFileSync(path.join(dir, 'package.json'), 'utf8'),
	);
	if (
		manifest.version !== CODEROT_VERSION ||
		hashPackageTree(dir) !== CODEROT_TREE_SHA256
	) {
		throw new Error(
			`@coderot-ai/cli is not the pinned ${CODEROT_VERSION} build (version or file hash differs): refusing to trust its output`,
		);
	}
};

const EXCLUDED =
	/(\.g\.cs$|routeTree\.gen\.ts$|\/generated\/|\/Migrations\/|^packages\/client-ts\/|\/openapi\.json$|^\.worktrees\/|\/node_modules\/)/;
const TEST_TS =
	/(^(apps\/front\/src|packages\/shared-ts)(\/.*\.(test|spec)\.[cm]?[tj]sx?$|\/(.*\/)?__tests__\/)|^apps\/front\/(e2e|tests)\/)/;
const TEST_CS = /(\.Spec\.cs$|^apps\/api\/(Lib\/Testing|Tests)\/)/;
const TOOLING =
	/^(packages\/(scripts-ts|lint-ts|lint-cs|scripts-cs)\/|apps\/front\/(scripts|tools)\/)/;
const CODE = /\.(cs|[cm]?[tj]sx?)$/;

/** Zone of a source file (zones of AGENTS.md "Code quality"), or null when not judged. */
export const classifyPath = (file: string): Zone | null => {
	if (!CODE.test(file) || EXCLUDED.test(file)) {
		return null;
	}
	if (TOOLING.test(file)) {
		return 'tooling';
	}
	if (file.startsWith('apps/api/')) {
		return TEST_CS.test(file) ? 'tests-api' : 'api';
	}
	if (TEST_TS.test(file)) {
		return 'tests-front';
	}
	if (/^(apps\/front\/src|packages\/shared-ts)\//.test(file)) {
		return 'front';
	}
	return null;
};

/** Files that never count toward the PR size budget. */
const SIZE_EXEMPT =
	/(pnpm-lock\.yaml$|package-lock\.json$|packages\.lock\.json$|\.lock$|\.snap$|\/__snapshots__\/|reason-guard-ref\.json$)/;
export const isSizeExempt = (file: string): boolean =>
	SIZE_EXEMPT.test(file) ||
	EXCLUDED.test(file) ||
	TEST_CS.test(file) ||
	TEST_TS.test(file) ||
	/(\/__tests__\/|\.(test|spec)\.[cm]?[tj]sx?$)/.test(file);

export type ZoneMetrics = Record<
	Zone,
	{ sloc: number; cognitive: number; duplicated: number }
>;

const unionLength = (ranges: [number, number][]): number => {
	let total = 0;
	let end = 0;
	for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) {
		total += Math.max(0, to - Math.max(from - 1, end));
		end = Math.max(end, to);
	}
	return total;
};

const cloneRanges = (snap: CoderotSnapshot) => {
	const byPath = new Map<string, [number, number][]>();
	for (const loc of (snap.clones ?? []).flatMap((c) => c.locations)) {
		byPath.set(loc.path, [
			...(byPath.get(loc.path) ?? []),
			[loc.start, loc.end],
		]);
	}
	return byPath;
};

/** A blob the gate can trust: parsed, fully measured, finite non-negative numbers. */
const validBlob = (b?: CoderotBlob): boolean =>
	!!b &&
	b.parsed !== false &&
	!b.unmeasuredFunctions &&
	Number.isFinite(b.sloc) &&
	b.sloc >= 0 &&
	(b.functions.length === 0 || b.sloc > 0) &&
	b.functions.every(
		(f) =>
			Number.isFinite(f.start) &&
			f.start >= 1 &&
			f.start <= f.end &&
			Number.isFinite(f.cognitive) &&
			f.cognitive >= 0,
	);

const validClone = (paths: Set<string>, locations: CloneLocation[]) =>
	locations.length > 1 &&
	locations.every(
		(l) =>
			paths.has(l.path) &&
			Number.isFinite(l.end) &&
			l.start >= 1 &&
			l.start <= l.end,
	);

/** Fails closed: an empty scan, one with no valid clone, or an invalid in-scope file. */
export const assertSnapshot = (snap: CoderotSnapshot): void => {
	const paths = new Set((snap.files ?? []).map((f) => f.path));
	const clones = snap.clones ?? [];
	if (paths.size === 0 || !clones.some((c) => validClone(paths, c.locations))) {
		throw new Error(
			'coderot snapshot is empty or has no valid clone (a real tree always has some)',
		);
	}
	if (
		clones.some((c) =>
			c.locations.some(
				(l) => !paths.has(l.path) || !(l.start >= 1 && l.start <= l.end),
			),
		)
	) {
		throw new Error(
			'coderot snapshot has a clone location outside the scan or out of range',
		);
	}
	for (const file of snap.files) {
		if (classifyPath(file.path) && !validBlob(snap.blobs[file.blob])) {
			throw new Error(`coderot could not fully measure ${file.path}`);
		}
	}
};

/** Every tracked file the gate judges must be in the scan (coderot silently skips e.g. "generated by" files). */
export const assertCoverage = (
	tracked: string[],
	snap: CoderotSnapshot,
): void => {
	const seen = new Set(snap.files.map((f) => f.path));
	const missing = tracked.filter((f) => classifyPath(f) && !seen.has(f));
	if (missing.length > 0) {
		throw new Error(
			'coderot did not measure judged file(s): ' + missing.join(', '),
		);
	}
};

export const measureZones = (snap: CoderotSnapshot): ZoneMetrics => {
	const out = Object.fromEntries(
		ZONES.map((z) => [z, { sloc: 0, cognitive: 0, duplicated: 0 }]),
	) as ZoneMetrics;
	const clones = cloneRanges(snap);
	for (const file of snap.files) {
		const zone = classifyPath(file.path);
		const blob = snap.blobs[file.blob];
		if (!zone || !blob) {
			continue;
		}
		out[zone].sloc += blob.sloc;
		for (const fn of blob.functions) {
			out[zone].cognitive += fn.cognitive;
		}
		out[zone].duplicated += unionLength(clones.get(file.path) ?? []);
	}
	return out;
};

const per1k = (value: number, sloc: number): number =>
	sloc === 0 ? 0 : Math.round((value / sloc) * 10000) / 10;

export const toBaselineZones = (m: ZoneMetrics): Record<Zone, ZoneBaseline> =>
	Object.fromEntries(
		ZONES.map((z) => [
			z,
			{
				complexityPer1k: per1k(m[z].cognitive, m[z].sloc),
				duplicationPer1k: per1k(m[z].duplicated, m[z].sloc),
			},
		]),
	) as Record<Zone, ZoneBaseline>;

const KEYS = ['complexityPer1k', 'duplicationPer1k'] as const;
const zoneNums = (zones: Record<Zone, ZoneBaseline>): Record<string, number> =>
	Object.fromEntries(
		ZONES.flatMap((z) => KEYS.map((k) => [z + '.' + k, zones[z][k]])),
	);

/** Ratchet: every zone metric must stay <= committed baseline + tolerance. */
export const checkRatchet = (
	measured: Record<Zone, ZoneBaseline>,
	baseline: Baseline,
): string[] => {
	const limit = zoneNums(baseline.zones);
	const now = zoneNums(measured);
	return Object.keys(limit)
		.filter((k) => !(now[k] <= limit[k] + baseline.tolerancePer1k))
		.map(
			(k) =>
				`RATCHET ${k}: ${now[k]} > baseline ${limit[k]} (+${baseline.tolerancePer1k} tolerance). Reduce complexity/duplication in this zone; never raise the baseline without an owner exception.`,
		);
};

const waiverKey = (e: { path: string; name: string }) => e.path + '::' + e.name;
const thresholds = (b: Baseline) =>
	new Map([
		['functionCap', b.functionCap],
		['prSizeMaxLines', b.prSizeMaxLines],
		['tolerancePer1k', b.tolerancePer1k],
		...Object.entries(zoneNums(b.zones)),
	]);

/** The PR baseline may only get stricter than the base branch's (owner label aside). */
export const checkBaselineNotRaised = (
	before: Baseline | null,
	after: Baseline,
	labels: string[],
): string[] => {
	if (labels.includes(OWNER_LABEL)) {
		return [];
	}
	if (!before) {
		return [
			`BASELINE introduced: the base branch has no quality-baseline.json; only the owner can allow it with the "${OWNER_LABEL}" label.`,
		];
	}
	const was = thresholds(before);
	const now = thresholds(after);
	const known = new Set(before.exceptions.map(waiverKey));
	// Only approvals added by this PR count: a stale entry cannot re-authorize a later raise.
	const old = new Set(before.ownerApproved ?? []);
	const approved = new Set(
		(after.ownerApproved ?? []).filter((a) => !old.has(a)),
	);
	const raised = [
		...[...was]
			.filter(([k, v]) => (now.get(k) ?? 0) > v)
			.map(([k, v]) => ({
				id: k + '=' + now.get(k),
				text: k + ' ' + v + ' -> ' + now.get(k),
			})),
		...after.exceptions
			.filter((e) => !known.has(waiverKey(e)))
			.map((e) => ({
				id: 'exception:' + waiverKey(e),
				text: 'new exception ' + waiverKey(e),
			})),
	].filter((r) => !approved.has(r.id));
	return raised.map(
		(r) =>
			`BASELINE raised (${r.text}). A baseline never rises; only the owner can allow it: the "${OWNER_LABEL}" label on the PR, or "${r.id}" in ownerApproved (CODEOWNERS review).`,
	);
};

export interface Touch {
	start: number;
	end: number;
	/** Pure deletion between lines start and end: only touches a function spanning both. */
	between: boolean;
	/** Pure deletion of only blank/comment lines: no function is modified. */
	trivial?: boolean;
}

const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

const GIT_ESCAPES = new Map<string, number>([
	['a', 7],
	['b', 8],
	['t', 9],
	['n', 10],
	['v', 11],
	['f', 12],
	['r', 13],
	['"', 34],
	['\\', 92],
]);

/** Git quotes paths with non-ASCII, control or quote characters as C-style octal escapes. */
const unquoteGitPath = (quoted: string): string => {
	const bytes: number[] = [];
	for (let i = 1; i < quoted.length - 1; i++) {
		if (quoted[i] !== '\\') {
			// One code point, not one UTF-16 unit: an emoji is two units.
			const char = String.fromCodePoint(quoted.codePointAt(i) ?? 0);
			bytes.push(...Buffer.from(char));
			i += char.length - 1;
			continue;
		}
		const octal = quoted.slice(i + 1, i + 4);
		if (/^[0-7]{3}$/.test(octal)) {
			bytes.push(Number.parseInt(octal, 8));
			i += 3;
			continue;
		}
		const escaped = GIT_ESCAPES.get(quoted[i + 1]);
		if (escaped === undefined) {
			throw new Error('cannot decode a quoted diff path: ' + quoted);
		}
		bytes.push(escaped);
		i += 1;
	}
	return Buffer.from(bytes).toString('utf8');
};

/** New path of one `+++` header, or null for `/dev/null`; an unreadable path fails instead of skipping it. */
const diffPath = (line: string): string | null => {
	const spec = line.slice(4);
	if (spec === '/dev/null') {
		return null;
	}
	let text = spec;
	if (spec.startsWith('"')) {
		const close = spec.lastIndexOf('"');
		const rest = spec.slice(close + 1);
		if (close < 1 || (rest !== '' && rest !== '\t')) {
			throw new Error('cannot parse the changed path in ' + line);
		}
		text = unquoteGitPath(spec.slice(0, close + 1));
	} else if (text.endsWith('\t')) {
		// git appends a tab when the name contains a space
		text = text.slice(0, -1);
	}
	if (!text.startsWith('b/') || text.length === 2) {
		throw new Error('cannot parse the changed path in ' + line);
	}
	return text.slice(2);
};

const hunkToTouch = (line: string): Touch | null => {
	const m = HUNK.exec(line);
	if (!m) {
		return null;
	}
	const start = Number(m[1]);
	const count = m[2] === undefined ? 1 : Number(m[2]);
	if (count === 0) {
		return { start, end: start + 1, between: true };
	}
	return { start, end: start + count - 1, between: false };
};

interface TouchScan {
	touches: Map<string, Touch[]>;
	current: Touch[];
	deletion?: Touch;
	inHunk: boolean;
}

const beginFile = (scan: TouchScan, line: string): void => {
	scan.current = [];
	const file = diffPath(line);
	if (file !== null) {
		scan.touches.set(file, scan.current);
	}
};

const beginHunk = (scan: TouchScan, touch: Touch): void => {
	scan.inHunk = true;
	scan.deletion = touch.between ? { ...touch } : undefined;
	scan.current.push(scan.deletion ?? touch);
};

const markDeletedLine = (scan: TouchScan, line: string): void => {
	if (!scan.inHunk || !scan.deletion || !line.startsWith('-')) {
		return;
	}
	// trivial only when every deleted line is blank or a comment
	const blank = /^-\s*(\/\/|\/\*|\*|#|$)/.test(line);
	scan.deletion.trivial = scan.deletion.trivial !== false && blank;
};

/** Parses `git diff -U0` output into touched new-file line ranges per path. */
export const parseTouches = (diff: string): Map<string, Touch[]> => {
	const scan: TouchScan = {
		touches: new Map(),
		current: [],
		inHunk: false,
	};
	for (const line of diff.split('\n')) {
		const touch = hunkToTouch(line);
		if (line.startsWith('diff --git ')) {
			scan.inHunk = false;
		} else if (!scan.inHunk && line.startsWith('+++ ')) {
			beginFile(scan, line);
		} else if (!scan.inHunk && line.startsWith('--- ')) {
			continue;
		} else if (touch) {
			beginHunk(scan, touch);
		} else {
			markDeletedLine(scan, line);
		}
	}
	return scan.touches;
};

/** Innermost function whose body holds the line: a nested function is judged alone. */
const ownerOf = (fns: CoderotFunction[], line: number) =>
	fns
		.filter((fn) => line >= fn.start && line <= fn.end)
		.sort((a, b) => a.end - a.start - (b.end - b.start))[0];

const touchedLines = (t: Touch): number[] => {
	if (t.between) {
		return t.trivial ? [] : [t.start, t.end];
	}
	return Array.from({ length: t.end - t.start + 1 }, (_, i) => t.start + i);
};

/** Functions of one file whose own body holds a touched line. */
const touchedFunctions = (fns: CoderotFunction[], touches: Touch[]) => {
	const owners = new Set<CoderotFunction>();
	for (const line of touches.flatMap(touchedLines)) {
		const owner = ownerOf(fns, line);
		if (owner) {
			owners.add(owner);
		}
	}
	return owners;
};

/** Base-tree snapshot, loaded at most once and only when a touched function is above the cap. */
export type BaseLoader = () => CoderotSnapshot;

const EMPTY_BASE: CoderotSnapshot = { files: [], blobs: {} };

/**
 * Storage key of a function in one file: its name plus its occurrence. Pairing only happens when the name is
 * unique in both trees (`baseComplexity`), so an occurrence never decides between two overloads.
 */
export const functionKey = (
	fns: CoderotFunction[],
	fn: CoderotFunction,
): string =>
	fn.name +
	'#' +
	fns.filter((other) => other.name === fn.name && other.start < fn.start)
		.length;

/** Base functions of one file: complexity keyed like `functionKey`, and how many share each name. */
export interface BaseFunctions {
	values: Map<string, number>;
	counts: Map<string, number>;
}

/** Cognitive complexity of each function of one base file, keyed like `functionKey`. */
export const baseFunctions = (
	snap: CoderotSnapshot,
	file: string,
): BaseFunctions => {
	const found = snap.files.find((f) => f.path === file);
	const blob = found ? snap.blobs[found.blob] : undefined;
	const values = new Map<string, number>();
	const counts = new Map<string, number>();
	if (!blob || !validBlob(blob)) {
		return { values, counts };
	}
	const ordered = [...blob.functions].sort((a, b) => a.start - b.start);
	for (const fn of ordered) {
		values.set(functionKey(ordered, fn), fn.cognitive);
		counts.set(fn.name, (counts.get(fn.name) ?? 0) + 1);
	}
	return { values, counts };
};

const nameCount = (fns: CoderotFunction[], name: string): number =>
	fns.filter((fn) => fn.name === name).length;

/**
 * Base value of one function, or undefined when it cannot be identified: its name must be unique in both
 * trees. Occurrence order cannot tell two C# overloads apart, so an ambiguous group fails closed and every
 * above-cap occurrence counts as new.
 */
const baseComplexity = (
	head: CoderotFunction[],
	base: BaseFunctions,
	fn: CoderotFunction,
): number | undefined =>
	nameCount(head, fn.name) === 1 && base.counts.get(fn.name) === 1
		? base.values.get(functionKey(head, fn))
		: undefined;

export type CapVerdict = 'ok' | 'new-over-cap' | 'not-lowered';

/**
 * Owner rule (#2554) for one touched function, one row per case:
 * | base | new | verdict |
 * | no match (new) | <= cap | ok |
 * | no match (new) | > cap | new-over-cap |
 * | <= cap | <= cap | ok |
 * | <= cap | > cap | new-over-cap (it may not rise above the cap) |
 * | > cap | < base | ok (it went down) |
 * | > cap | >= base | not-lowered |
 */
export const capVerdict = (
	base: number | undefined,
	now: number,
	cap: number,
): CapVerdict => {
	if (now <= cap) {
		return 'ok';
	}
	if (base === undefined || base <= cap) {
		return 'new-over-cap';
	}
	if (now < base) {
		return 'ok';
	}
	return 'not-lowered';
};

const capError = (
	file: string,
	fn: CoderotFunction,
	base: number | undefined,
	verdict: CapVerdict,
	cap: number,
): string => {
	const measured =
		base === undefined ? `${fn.cognitive}` : `${fn.cognitive} (was ${base})`;
	if (verdict === 'not-lowered') {
		return `FUNCTION ${file}:${fn.start} ${fn.name}: cognitive complexity ${measured} > ${cap}. A function above the cap must go down in every PR that touches it.`;
	}
	return `FUNCTION ${file}:${fn.start} ${fn.name}: cognitive complexity ${measured} > ${cap}. A new or modified function must be <= ${cap}: split it.`;
};

export const checkFunctionCap = (
	snap: CoderotSnapshot,
	touches: Map<string, Touch[]>,
	baseline: Baseline,
	base: BaseLoader = () => EMPTY_BASE,
	/** New path -> old path, from `git diff --numstat -M`: a renamed file keeps its base functions. */
	renames: Map<string, string> = new Map(),
): string[] => {
	let baseSnap: CoderotSnapshot | undefined;
	const baseOf = (file: string) => {
		baseSnap ??= base();
		return baseFunctions(baseSnap, renames.get(file) ?? file);
	};
	return snap.files.flatMap((file) => {
		const fileTouches = touches.get(file.path);
		const blob = snap.blobs[file.blob];
		if (!fileTouches || !blob || !classifyPath(file.path)) {
			return [];
		}
		return [...touchedFunctions(blob.functions, fileTouches)].flatMap((fn) => {
			const was =
				fn.cognitive > baseline.functionCap
					? baseComplexity(blob.functions, baseOf(file.path), fn)
					: undefined;
			// The identity guard runs before waivers: a new name, or one shared by overloads, has no
			// single base function a waiver could cover.
			if (
				was !== undefined &&
				baseline.exceptions.some(
					(e) => waiverKey(e) === file.path + '::' + fn.name,
				)
			) {
				return [];
			}
			const verdict = capVerdict(was, fn.cognitive, baseline.functionCap);
			if (verdict === 'ok') {
				return [];
			}
			return [capError(file.path, fn, was, verdict, baseline.functionCap)];
		});
	});
};

/** `a => b` without a brace: the old and new path split at the last arrow. */
const arrowPair = (name: string): [string, string] => {
	const at = name.lastIndexOf(' => ');
	if (at < 0) {
		return [name, name];
	}
	return [name.slice(0, at), name.slice(at + 4)];
};

/**
 * `git diff --numstat -M` prints a rename as `a => b` or `d/{a => b}/x`: the old and new paths.
 * A plain path is its own pair.
 */
export const renamePair = (name: string): [from: string, to: string] => {
	const brace = /\{([^{}]*?) => ([^{}]*?)\}/.exec(name);
	if (!brace) {
		return arrowPair(name);
	}
	const from = name.replace(brace[0], () => brace[1]);
	const to = name.replace(brace[0], () => brace[2]);
	return [from.replace('//', '/'), to.replace('//', '/')];
};

/** `git diff --numstat -M` prints renames as `a => b` or `d/{a => b}/x`: keep the new path. */
export const renamedTo = (name: string): string => renamePair(name)[1];

/** New path -> old path of every rename in `git diff --numstat -M` output. */
export const parseRenames = (numstat: string): Map<string, string> =>
	new Map(
		numstat
			.split('\n')
			.map((line) => renamePair(line.split('\t').slice(2).join('\t')))
			.filter(([from, to]) => from !== to)
			.map(([from, to]): [string, string] => [to, from]),
	);

/** Only added lines count: deleting code is cheap to review and must never push a PR over the budget. */
export const countSizedLines = (numstat: string): number => {
	let total = 0;
	for (const line of numstat.split('\n')) {
		const [added, , ...rest] = line.split('\t');
		const file = renamedTo(rest.join('\t'));
		if (!file || isSizeExempt(file) || added === '-') {
			continue;
		}
		total += Number(added);
	}
	return total;
};

export const checkPrSize = (
	lines: number,
	labels: string[],
	baseline: Baseline,
): string[] => {
	if (lines <= baseline.prSizeMaxLines || labels.includes(SIZE_LABEL)) {
		return [];
	}
	return [
		`SIZE ${lines} added lines (excluding tests, generated files, migrations, lockfiles, snapshots) > ${baseline.prSizeMaxLines}. Split the PR; only the owner may allow it with the "${SIZE_LABEL}" label.`,
	];
};

const run = (cmd: string, args: string[], cwd = repoRoot()): string => {
	const r = spawnSync(cmd, args, {
		cwd,
		encoding: 'utf8',
		maxBuffer: 512 * 1024 * 1024,
		timeout: 10 * 60 * 1000,
	});
	if (r.error || r.status !== 0) {
		throw new Error(
			`${cmd} ${args.join(' ')} failed:\n${r.error ?? ''}${r.stderr}${r.stdout}`,
		);
	}
	return r.stdout;
};

/** Runs the pinned measurement tool in `cwd` and returns the one snapshot it wrote. */
const analyze = (cwd: string, since: string, out: string): CoderotSnapshot => {
	run(
		process.execPath,
		[coderotBin, 'analyze', '--since-commit', since, '--out', out],
		cwd,
	);
	const dir = path.join(out, 'snapshots');
	const [name] = fs.readdirSync(dir);
	return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
};

const readSnapshot = (): CoderotSnapshot => {
	assertCoderotIntegrity();
	const out = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-'));
	try {
		return analyze(repoRoot(), 'HEAD', out);
	} finally {
		fs.rmSync(out, { recursive: true, force: true });
	}
};

/**
 * Measures another commit with the same pinned tool, in a throwaway worktree: about 5 s, nothing leaves the
 * machine. Only called when a touched function sits above the cap; every other case needs no base value.
 */
export const measureCommit = (
	rev: string,
	cwd = repoRoot(),
): CoderotSnapshot => {
	assertCoderotIntegrity();
	let worktree: string | undefined;
	let out: string | undefined;
	try {
		worktree = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-base-'));
		out = fs.mkdtempSync(path.join(os.tmpdir(), 'quality-'));
		run('git', ['worktree', 'add', '--detach', '--quiet', worktree, rev], cwd);
		return analyze(worktree, 'HEAD', out);
	} finally {
		if (worktree) {
			const removed = spawnSync(
				'git',
				['worktree', 'remove', '--force', worktree],
				{ cwd },
			);
			fs.rmSync(worktree, { recursive: true, force: true });
			// A failed remove (directory gone, interrupted add) leaves a stale registration behind.
			if (removed.status !== 0) {
				spawnSync('git', ['worktree', 'prune'], { cwd });
			}
		}
		if (out) {
			fs.rmSync(out, { recursive: true, force: true });
		}
	}
};

export type EventPayload = {
	pull_request?: {
		base?: { sha?: string };
		head?: { sha?: string };
		labels?: { name: string }[];
	};
	merge_group?: { base_sha?: string };
};

const readEvent = (): EventPayload => {
	const eventPath = process.env.GITHUB_EVENT_PATH;
	return eventPath ? JSON.parse(fs.readFileSync(eventPath, 'utf8')) : {};
};

/** The branch the PR targets (event base sha), not a hardcoded develop. */
export const baseRef = (event: EventPayload): string =>
	event.pull_request?.base?.sha ??
	event.merge_group?.base_sha ??
	'origin/develop';

/**
 * A pull_request checkout of refs/pull/N/merge is a synthetic merge: HEAD^1 is the target tip and HEAD^2 the PR head.
 * A PR head that is itself a merge commit also has two parents, so HEAD^1 is only trusted when HEAD^2 is the event head.
 */
const mergeParent = (event: EventPayload, cwd = repoRoot()): string | null => {
	const head = event.pull_request?.head?.sha;
	if (!event.pull_request?.base?.sha || !head) {
		return null;
	}
	const parents = run('git', ['rev-list', '--parents', '-n', '1', 'HEAD'], cwd)
		.trim()
		.split(' ');
	return parents.length === 3 && parents[2] === head ? parents[1] : null;
};

/** Diff base: the commit the checkout was actually built on (QUALITY_BASE overrides both this and the baseline tip). */
export const resolveBase = (event: EventPayload, cwd = repoRoot()): string => {
	if (process.env.QUALITY_BASE) {
		return process.env.QUALITY_BASE;
	}
	const merge = mergeParent(event, cwd);
	if (merge) {
		return merge;
	}
	const base = run('git', ['merge-base', 'HEAD', baseRef(event)], cwd).trim();
	if (!base) {
		throw new Error(`cannot resolve a diff base against ${baseRef(event)}`);
	}
	return base;
};

/** Baseline-not-raised runs on the PR event and in the merge queue (no labels there: only ownerApproved lets a raise land); size on PRs and locally. */
export const policyFor = (eventName?: string) => ({
	baseline: eventName === 'pull_request' || eventName === 'merge_group',
	size: eventName === undefined || eventName === 'pull_request',
});

const baselineRel = 'packages/scripts-ts/src/quality-baseline.json';

/** Only "file absent in a readable base tree" means bootstrap; an unreadable base throws. */
/** Only a clean "path not in tree" means bootstrap; an unreadable base, tree or blob throws. */
export const readBaselineAt = (
	base: string,
	cwd = repoRoot(),
): Baseline | null => {
	const git = (args: string[]) => {
		const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
		if (r.status !== 0) {
			throw new Error(
				'cannot read ' + base + ' (shallow or corrupt checkout?): ' + r.stderr,
			);
		}
		return r.stdout;
	};
	git(['rev-parse', '--verify', base + '^{commit}']);
	if (git(['ls-tree', base, '--', baselineRel]).trim() === '') {
		return null;
	}
	return parseBaseline(git(['show', base + ':' + baselineRel]));
};

const main = (): number => {
	const baseline = parseBaseline(fs.readFileSync(baselinePath, 'utf8'));
	const snap = readSnapshot();
	assertSnapshot(snap);
	assertCoverage(run('git', ['ls-files', '-z']).split('\0'), snap);
	const metrics = measureZones(snap);
	const measured = toBaselineZones(metrics);
	console.log(JSON.stringify(measured));
	const event = readEvent();
	const base = resolveBase(event);
	const policy = policyFor(process.env.GITHUB_EVENT_NAME);
	const local = process.env.GITHUB_EVENT_NAME === undefined;
	const labels = [
		...(event.pull_request?.labels ?? []).map((l) => l.name),
		...(local && process.env.QUALITY_SIZE_EXCEPTION ? [SIZE_LABEL] : []),
	];
	const tip = policy.baseline
		? readBaselineAt(
				process.env.QUALITY_BASE ?? mergeParent(event) ?? baseRef(event),
			)
		: null;
	// Introduction was gated (label) on the PR event; the queue only re-checks later raises.
	const queueIntro = process.env.GITHUB_EVENT_NAME === 'merge_group' && !tip;
	// Quote no non-ASCII path: `parseRenames`/`countSizedLines` read numstat paths raw; `parseTouches`
	// still decodes the quotes git keeps for tabs, quotes and backslashes.
	const numstat = run('git', [
		'-c',
		'core.quotePath=false',
		'diff',
		'--numstat',
		'-M',
		base,
		'HEAD',
	]);
	const touches = parseTouches(
		run('git', [
			'-c',
			'core.quotePath=false',
			'diff',
			'-U0',
			'-M',
			base,
			'HEAD',
		]),
	);
	// Measured only when a touched function is above the cap; a base equal to HEAD reuses the scanned tree.
	let baseSnap: CoderotSnapshot | undefined;
	const loadBase = () => {
		baseSnap ??=
			run('git', ['rev-parse', base]).trim() ===
			run('git', ['rev-parse', 'HEAD']).trim()
				? snap
				: measureCommit(base);
		return baseSnap;
	};
	const errors = [
		...(policy.baseline
			? checkBaselineNotRaised(
					tip,
					baseline,
					queueIntro ? [OWNER_LABEL] : labels,
				)
			: []),
		...checkRatchet(measured, baseline),
		...checkFunctionCap(
			snap,
			touches,
			baseline,
			loadBase,
			parseRenames(numstat),
		),
		...(policy.size
			? checkPrSize(countSizedLines(numstat), labels, baseline)
			: []),
	];
	for (const e of errors) {
		console.error(e);
	}
	return errors.length === 0 ? 0 : 1;
};

if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	process.exit(main());
}
