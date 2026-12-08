import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'vitest';
import suppressionInventory from '~/lib/testing/suppression-inventory.json';
import {
	diffSuppressionInventory,
	findSuppressionSitesInSource,
	isPreviousLineSuppressed,
	type SuppressionSite,
} from '~/lib/testing/suppression-reason';

// Guards docs/guides/front/conventions.md's §Content & data honesty rule:
// "never render fabricated or placeholder admin data".
//
// r5-F5 found the original guard (a single TODO(contract)-then-em-dash
// adjacency check) missed every other shape the same violation actually
// takes in this codebase: a whole Security card rendering a contract-absence
// message as if it were product content, and raw `|| '-'`/`|| '—'` fallbacks
// silently standing in for required identity data in table cells. None of
// those needed a `TODO(contract)` comment nearby to read as fabricated data
// to an administrator — the comment was never the signal, the rendered
// placeholder-as-data was. This file now checks for each shape independently
// so a future regression fails on substance, not on this one adjacency.
const staffDir = path.resolve(fileURLToPath(new URL('.', import.meta.url)));

// r5-guards: `tenants/**` was temporarily exempted from the raw-dash-fallback
// check because it was mid-edit by a concurrent packet and several files
// there carried the same `|| '—'` shape for REQUIRED identity fields
// (`tenants/$tenantId/users.tsx`, `tenants/$tenantId.tsx`,
// `tenants/$tenantId/invitations.tsx`, `tenants/$tenantId/roles.tsx`,
// `tenants/$tenantId/users/$userId.tsx`). Those have all been swept — the
// mappers now guarantee non-null email/name, so the rendering-boundary
// fallback was dead defensive code and has been removed — so the exemption
// is gone and this check now runs repeat-wide, same as the other two.
// `tenants/**`'s remaining `'—'`/`??` fallbacks are for genuinely OPTIONAL
// fields (tenant code/legalName/avatarUrl, a role enum, and date
// formatters' "no value" case) and are not this rule's target.
type PlaceholderCheck = {
	name: string;
	description: string;
	pattern: RegExp;
};

const CHECKS: PlaceholderCheck[] = [
	{
		name: 'todo-contract-dash-adjacency',
		description:
			'a `TODO(contract)` comment immediately followed by a bare dash rendered as the only content',
		// Accepts both the em-dash and a plain hyphen after the comment — the
		// original pattern only matched the em-dash.
		pattern: /\{\/\*\s*TODO\(contract\)[\s\S]*?\*\/\}\s*[—-]/,
	},
	{
		name: 'raw-dash-fallback',
		description:
			"a raw '-'/'—' literal (quoted or backtick-delimited, including inside a template-literal composition) used as a JSX fallback for otherwise-real data (`value || '-'`, `cond ? '—' : value`, `value ?? '—'`, `` `${x ?? `—`}` ``), which reads as real data to an administrator",
		// W6-GUARDS (tests F7 / users-auth F11): the nullish-coalescing form
		// (`value ?? '—'`) matched NONE of the three branches — `||`, the
		// ternary `? '-' :`, and a bare `: '-'` — even though it is
		// semantically identical to the `||` fallback for the exact case this
		// rule exists to catch (a required field whose value is null/undefined
		// renders a dash as if it were real data). Added as its own branch
		// rather than folded into `||`'s branch so each shape stays independently
		// readable/testable.
		// F824 (tests F8): the dash literal's delimiter class was ['"] only, so
		// a BACKTICK-delimited dash — e.g. the template-literal composition
		// `${x ?? `—`}` — escaped every branch while rendering exactly the same
		// fabricated placeholder. All four branches now accept ` as a delimiter.
		pattern:
			/(\|\|\s*['"`][-—]['"`])|(\?\?\s*['"`][-—]['"`])|(\?\s*['"`][-—]['"`]\s*:)|(:\s*['"`][-—]['"`](?!\s*[a-zA-Z]))/,
	},
	{
		name: 'not-available-key-as-content',
		description:
			'a translation key ending in `-not-available` rendered directly as page content (internal roadmap/API-absence prose standing in for a real feature)',
		pattern: /\bt\(\s*['"][\w-]+-not-available['"]/,
	},
];

// An opt-out comment on the line directly above the offending line, mirroring
// check-design-system.mjs's `design-system-ignore` convention and
// i18n-key-coverage.test.ts's `i18n-guard-ignore` — requires a reason so the
// suppression has to be argued, not just added. Reserved for genuinely
// defensible dash fallbacks that are NOT identity fabrication — e.g. a
// relative-time/date formatter's "no value" case (`formatRelativeTime`-style
// `condition ? t(key) : '—'`), which every reviewer in this remediation chain
// (r5-shell, W5-UA, W5-TEN) independently classified as a distinct, accepted
// UX convention rather than a fabricated identity.
// W5-HARDEN2: this used to be its own `previous.indexOf(marker)` scan, which
// (unlike inventory discovery) honoured a marker embedded anywhere on the
// previous line — including after real code. It now defers entirely to
// `isPreviousLineSuppressed`, the single shared parser also used by
// `findSuppressionSitesInSource`/the inventory diff below, so this guard and
// the inventory can never again disagree about what counts as a suppression
// site. See lib/testing/suppression-reason.ts for the full rationale.
const isDataHonestySuppressed = (
	lines: string[],
	lineNumber: number,
): boolean =>
	isPreviousLineSuppressed(lines, lineNumber, 'data-honesty-ignore');

const collectSourceFiles = async (dir: string): Promise<string[]> => {
	const entries = await readdir(dir, { withFileTypes: true });
	const files: string[] = [];

	for (const entry of entries) {
		const fullPath = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			files.push(...(await collectSourceFiles(fullPath)));
			continue;
		}
		if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
			files.push(fullPath);
		}
	}

	return files;
};

type SourceFile = { file: string; source: string };

// The staff surface tree walk + full-file read is repeated once per CHECK
// below plus once more for the lib/testing/suppression-inventory.json diff. Under vitest's
// file-level parallelism, redoing that IO 4x per run starves other workers'
// CPU/IO budget in the full suite — see W6-FLAKE. Cached once per test-file
// process since the tree doesn't change mid-run.
let cachedSourceFiles: Promise<SourceFile[]> | null = null;

const getSourceFiles = (dir: string): Promise<SourceFile[]> => {
	cachedSourceFiles ??= collectSourceFiles(dir).then((files) =>
		Promise.all(
			files.map(async (file) => ({
				file,
				source: await readFile(file, 'utf8'),
			})),
		),
	);
	return cachedSourceFiles;
};

describe('staff surface data-honesty guard', () => {
	for (const check of CHECKS) {
		test(`never renders ${check.description}`, async () => {
			const files = await getSourceFiles(staffDir);
			const offenders: string[] = [];

			for (const { file, source } of files) {
				const lines = source.split('\n');
				const relativePath = path.relative(staffDir, file);
				// `matchAll` (not a single `.test()`) so a multi-line match — the
				// todo-contract-dash-adjacency pattern spans a comment line and the
				// dash on the next line — still reports the DASH's line number, not
				// just whether the file matched anywhere at all.
				const globalPattern = new RegExp(
					check.pattern.source,
					check.pattern.flags.includes('g')
						? check.pattern.flags
						: `${check.pattern.flags}g`,
				);

				for (const match of source.matchAll(globalPattern)) {
					const lineNumber = source
						.slice(0, match.index + match[0].length)
						.split('\n').length;
					if (!isDataHonestySuppressed(lines, lineNumber)) {
						offenders.push(`${relativePath}:${lineNumber}`);
					}
				}
			}

			expect(offenders).toEqual([]);
		});
	}
});

// W6-GUARDS (tests F7 / users-auth F11): `raw-dash-fallback` matched `||` and
// the ternary forms but not nullish coalescing (`??`) — the exact shape a
// required tenant identity field used to render the prohibited placeholder
// through, undetected. This directly exercises the pattern (not the whole
// repo sweep) so the evasion is provably closed independent of which real
// files currently use the shape.
describe('raw-dash-fallback pattern catches the nullish-coalescing (??) shape', () => {
	const rawDashFallbackCheck = CHECKS.find(
		(check) => check.name === 'raw-dash-fallback',
	);
	if (!rawDashFallbackCheck) {
		throw new Error('raw-dash-fallback check not found');
	}
	const pattern = rawDashFallbackCheck.pattern;

	test("matches a `value ?? '—'` fallback", () => {
		expect(pattern.test("value={user.tenantId ?? '—'}")).toBe(true);
	});

	test("matches a `value ?? '-'` fallback (plain hyphen)", () => {
		expect(pattern.test("value={user.tenantId ?? '-'}")).toBe(true);
	});

	// F824 (tests F8): the dash literal's delimiters only allowed `'`/`"`, so
	// a backtick-delimited dash — including inside the template-literal
	// composition `` `${x ?? `—`}` `` — escaped the pattern entirely while
	// rendering exactly the same fabricated placeholder.
	test('F824-tests-F8: matches a backtick-dash fallback (`x ?? `—``)', () => {
		expect(pattern.test('value={x ?? `—`}')).toBe(true);
	});

	test('F824-tests-F8: matches a backtick dash inside a template-literal interpolation', () => {
		expect(pattern.test('`${x ?? `—`}`')).toBe(true);
	});

	test('does not match an ordinary ?? fallback to a non-dash default', () => {
		expect(pattern.test("value={user.tenantId ?? 'Unknown'}")).toBe(false);
	});
});

describe('data-honesty-ignore suppression requires a substantive reason', () => {
	// `isDataHonestySuppressed` only inspects the line directly above the
	// offending line, so each fixture below is a two-line `lines` array: the
	// suppression comment, then a stand-in offending line (content is
	// irrelevant to the function under test — only line[lineNumber - 2] is
	// read for lineNumber 2).
	const expectNotSuppressed = (previousLine: string) =>
		expect(isDataHonestySuppressed([previousLine, "'—'"], 2)).toBe(false);

	test('rejects an empty JSX comment marker (`*/}` is not a reason)', () => {
		expectNotSuppressed('{/* data-honesty-ignore: */}');
	});

	test('rejects an empty line-comment marker', () => {
		expectNotSuppressed('// data-honesty-ignore:');
	});

	test('rejects an empty block-comment marker with trailing whitespace', () => {
		expectNotSuppressed('/* data-honesty-ignore:   */');
	});

	test('rejects a single-character non-reason', () => {
		expectNotSuppressed('{/* data-honesty-ignore: . */}');
	});

	test('rejects an empty JSX comment marker with trailing spaces', () => {
		expectNotSuppressed('{/* data-honesty-ignore: */}   ');
	});

	test('accepts a genuine reasoned suppression', () => {
		expect(
			isDataHonestySuppressed(
				[
					"{/* data-honesty-ignore: relative-time formatter's no-value case, not fabricated identity */}",
					"'—'",
				],
				2,
			),
		).toBe(true);
	});

	// W5-VERIFY2 planted `{/* data-honesty-ignore: xxx */}` and it suppressed
	// the violation — "at least 3 word characters" is not a substantive
	// reason. These four evasions are different in shape from that one plant
	// and from each other: a three-letter repeated-character word, a
	// digit-only "reason", a punctuation-only "reason", and a reason stitched
	// from three throwaway one-letter words that would otherwise clear a
	// naive word-count-only bar.
	test('rejects a repeated-character noise word (`xxx` is not a reason)', () => {
		expectNotSuppressed('{/* data-honesty-ignore: xxx */}');
	});

	test('rejects a digit-only noise reason', () => {
		expectNotSuppressed('{/* data-honesty-ignore: 123 456 789 */}');
	});

	test('rejects a punctuation-only noise reason', () => {
		expectNotSuppressed('{/* data-honesty-ignore: !!! --- ??? */}');
	});

	test('rejects three throwaway one-letter words stitched together', () => {
		expectNotSuppressed('{/* data-honesty-ignore: a b c */}');
	});
});

describe('data-honesty-ignore suppression sites match the committed inventory', () => {
	// W5-HARDEN: reason-quality alone can't stop `aaa` becoming "suppressed
	// because of reasons" — a plausible-looking sentence clears any regex bar.
	// This is the structural backstop: every real suppression site in this
	// directory must be checked into lib/testing/suppression-inventory.json, so a NEW or
	// REWORDED suppression shows up in the diff, with its reason, for a
	// reviewer to actually read. An undocumented suppression fails the guard
	// even if its reason is perfectly substantive.
	test('every data-honesty-ignore site under the staff surface is documented, and no inventory entry is stale', async () => {
		const files = await getSourceFiles(staffDir);
		const found: SuppressionSite[] = [];

		for (const { file, source } of files) {
			const relativePath = `src/routes/authed/staff/${path.relative(staffDir, file).split(path.sep).join('/')}`;
			found.push(
				...findSuppressionSitesInSource(source, relativePath).filter(
					(site) => site.convention === 'data-honesty-ignore',
				),
			);
		}

		const relevantInventory = (
			suppressionInventory as SuppressionSite[]
		).filter(
			(site) =>
				site.convention === 'data-honesty-ignore' &&
				site.file.startsWith('src/routes/authed/staff/'),
		);

		const { undocumented, stale } = diffSuppressionInventory(
			found,
			relevantInventory,
		);

		expect(undocumented, 'undocumented suppression sites').toEqual([]);
		expect(stale, 'stale inventory entries').toEqual([]);
	});
});
