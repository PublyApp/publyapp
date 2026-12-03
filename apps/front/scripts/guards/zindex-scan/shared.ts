import { ts } from 'ts-morph';

/**
 * The shared kernel of the z-index scan modules: the diagnostic shape, the
 * script-source utilities every module parses with, the source-position
 * helpers, the comment stripper, and the compiled-CSS allow-list.
 *
 * These live here — not in `check-zindex-guard.ts` — so the guard and the
 * `zindex-scan/` modules depend on one small module instead of on each other.
 */

/** A diagnostic row every z-index guard check reports. */
export type ZIndexViolation = {
	ruleId: string;
	message: string;
	file?: string;
	line?: number;
	source?: string;
};

/**
 * The scanner is only consumed through its candidate extractor, so the guard
 * types it structurally: the real `@tailwindcss/oxide` Scanner satisfies it,
 * and unit fixtures can supply the same surface.
 */
export type ZIndexCandidateScanner = {
	getCandidatesWithPositions: (input: {
		file: string;
		content: string;
		extension: string;
	}) => Array<{ candidate: string; position: number }>;
};

/** One container (rule or at-rule) a compiled CSS declaration sits in. */
export type CssContainerDescription =
	| { type: 'rule'; selector: string }
	| { type: 'at-rule'; name: string; params: string };

/** One documented raw `z-index:` declaration the compiled gate allows. */
export type KnownRawZIndexDeclaration = {
	ancestors: CssContainerDescription[];
	selector: string;
	declaration: string;
	count: number;
	reason?: string;
};

/**
 * The compiled-CSS declaration gate a scan module needs, injected by the
 * guard so the module does not import the 5,000-line script. The real
 * implementation is `checkCompiledCssZIndex` in the guard.
 */
export type StaticCssChecker = (
	compiledCss: string,
	allowlisted?: readonly KnownRawZIndexDeclaration[],
	sourceName?: string,
	options?: { canonicalScaleTokens?: ReadonlySet<string> | null },
) => ZIndexViolation[];

/** The class classifier a scan module needs, injected by the guard. */
export type ClassifyZUtility = (
	candidate: string,
	canonicalScaleTokens?: ReadonlySet<string> | null,
) => 'allowed' | 'raw' | null;

export const SCRIPT_EXTENSIONS = new Set([
	'.ts',
	'.tsx',
	'.js',
	'.jsx',
	'.mjs',
	'.cjs',
	'.ts',
	'.cts',
]);

export const scriptKindForPath = (filePath: string): ts.ScriptKind => {
	if (filePath.endsWith('.tsx')) {
		return ts.ScriptKind.TSX;
	}
	if (filePath.endsWith('.jsx')) {
		return ts.ScriptKind.JSX;
	}
	return ts.ScriptKind.TS;
};

export const asciiLowerCase = (text: string): string =>
	text.replace(/[A-Z]/g, (character) =>
		String.fromCharCode(character.charCodeAt(0) + 32),
	);

export const isInsideAnyRange = (
	position: number,
	ranges: ReadonlyArray<readonly [number, number]>,
): boolean => {
	for (const [start, end] of ranges) {
		if (position >= start && position < end) {
			return true;
		}
	}
	return false;
};

export const lineForOffset = (source: string, offset: number): number =>
	source.slice(0, offset).split('\n').length;

// PostCSS failures on arbitrary static payloads carry a terse `reason`; the
// diagnostics name it so a developer can find the offending syntax without a
// stack trace into PostCSS internals.
export const cssParseFailureReason = (error: unknown): string => {
	if (typeof error === 'object' && error != null && 'reason' in error) {
		const reason: unknown = error.reason;
		if (typeof reason === 'string') {
			return reason;
		}
	}
	if (typeof error === 'object' && error != null && 'message' in error) {
		const message: unknown = error.message;
		if (typeof message === 'string') {
			return message;
		}
	}
	return String(error);
};

// ---------------------------------------------------------------------------
// Comment stripping — string-aware so a `//` or `/*` inside a string/template
// literal is never mistaken for a comment. Comment bodies are replaced with
// same-length whitespace so candidate character offsets stay valid.
// ---------------------------------------------------------------------------
const blankRange = (chars: string[], from: number, to: number): void => {
	for (let k = from; k < to; k += 1) {
		if (chars[k] !== '\n') {
			chars[k] = ' ';
		}
	}
};

/** Blanks a `//` comment and returns the index of its line break. */
const blankLineComment = (chars: string[], start: number): number => {
	let k = start;
	while (k < chars.length && chars[k] !== '\n') {
		chars[k] = ' ';
		k += 1;
	}
	return k;
};

/** Blanks a block comment and returns the index after it. */
const blankBlockComment = (chars: string[], start: number): number => {
	let k = start + 2;
	while (k < chars.length && !(chars[k] === '*' && chars[k + 1] === '/')) {
		k += 1;
	}
	blankRange(chars, start, k + 2);
	return k + 2;
};

/** Returns the index after a quoted string that opens at `start`. */
const skipQuotedString = (
	chars: string[],
	start: number,
	quote: string,
): number => {
	let k = start + 1;
	while (k < chars.length && chars[k] !== quote) {
		k += chars[k] === '\\' ? 2 : 1;
	}
	return k + 1;
};

/** Returns the index after the template literal opening at `openIndex`. */
const skipTemplateLiteral = (chars: string[], openIndex: number): number => {
	let j = openIndex + 1;
	while (j < chars.length) {
		const c = chars[j];
		if (c === '`') {
			return j + 1;
		}
		if (c === '\\') {
			j += 2;
		} else if (c === '$' && chars[j + 1] === '{') {
			j = blankCodeComments(chars, j + 2, '}');
		} else {
			j += 1;
		}
	}
	return chars.length;
};

/** One step of code scanning at `j`: blanks comments, skips literals; returns the next index. */
const stepCode = (chars: string[], j: number): number => {
	const c = chars[j];
	const next = chars[j + 1];
	if (c === '/' && next === '/') {
		return blankLineComment(chars, j);
	}
	if (c === '/' && next === '*') {
		return blankBlockComment(chars, j);
	}
	if (c === '"' || c === "'") {
		return skipQuotedString(chars, j, c);
	}
	if (c === '`') {
		return skipTemplateLiteral(chars, j);
	}
	return j + 1;
};

const blankCodeComments = (
	chars: string[],
	start: number,
	terminator: string,
): number => {
	let j = start;
	while (j < chars.length) {
		if (chars[j] === terminator) {
			return j + 1;
		}
		j = stepCode(chars, j);
	}
	return chars.length;
};

export const stripComments = (source: string): string => {
	const chars = source.split('');
	blankCodeComments(chars, 0, '\u0000');
	return chars.join('');
};

// ---------------------------------------------------------------------------
// The one raw `z-index:` declaration in app.css is deliberate: the sticky
// table header. `.publy-table-card`'s `overflow: hidden` does NOT establish a
// stacking context (it only clips), so the header's `z-index: 5` competes in
// the page-level stacking context — which is exactly why the value must stay
// below every scale tier: `--publy-z-raised` is 10, so nothing scale-routed
// collides. The header needs *some* z-index because the sticky cells are
// earlier in DOM order than the body rows they scroll over, and a later,
// painted body cell would otherwise cover them; the value just needs to be
// above those rows and below every tier. Inventing a scale tier for a single
// internal rule would widen the scale for no architectural gain. This is the
// documented out-of-scope bucket for raw CSS declarations — it is seen here,
// named, bound to its exact selector list and expected occurrence count, and
// reasoned about, not silently ignored.
// ---------------------------------------------------------------------------
export const KNOWN_RAW_Z_INDEX_DECLARATIONS: KnownRawZIndexDeclaration[] = [
	{
		ancestors: [{ type: 'at-rule', name: 'layer', params: 'components' }],
		selector:
			".publy-data-table thead [data-slot='table-column'], " +
			".publy-data-table thead [data-slot='table-sortable-column-header'], " +
			".publy-data-table thead [data-slot='table-selection-cell']",
		declaration: 'z-index: 5',
		count: 1,
		reason:
			'.publy-data-table thead sticky cells: lifted above the scrolled body rows ' +
			'inside the table scroll container, deliberately below --publy-z-raised: 10 ' +
			'(the card does not create a stacking context). Bound to this exact @layer ' +
			'ancestry, selector list, and expected occurrence count, so a raw z-index: 5 ' +
			'anywhere else reds.',
	},
];
