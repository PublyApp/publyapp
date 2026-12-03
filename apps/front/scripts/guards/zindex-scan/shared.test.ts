import assert from 'node:assert/strict';
import test from 'node:test';

import { ts } from 'ts-morph';

import {
	asciiLowerCase,
	cssParseFailureReason,
	isInsideAnyRange,
	lineForOffset,
	SCRIPT_EXTENSIONS,
	scriptKindForPath,
	stripComments,
} from './shared.ts';

void test('shared: script extensions and parse kinds cover TS and JSX', () => {
	assert.equal(SCRIPT_EXTENSIONS.has('.tsx'), true);
	assert.equal(SCRIPT_EXTENSIONS.has('.cts'), true);
	assert.equal(SCRIPT_EXTENSIONS.has('.css'), false);
	assert.equal(scriptKindForPath('a.tsx'), ts.ScriptKind.TSX);
	assert.equal(scriptKindForPath('a.jsx'), ts.ScriptKind.JSX);
	assert.equal(scriptKindForPath('a.ts'), ts.ScriptKind.TS);
});

void test('shared: comment stripping preserves strings and templates', () => {
	const commented = 'const a = 1; // z-50\nconst b = 2;';
	const stripped = stripComments(commented);
	assert.equal(stripped.length, commented.length);
	assert.equal(stripped.includes('z-50'), false);
	assert.equal(stripped.includes('//'), false);
	assert.equal(stripComments('const s = "z-50";'), 'const s = "z-50";');
	assert.equal(
		stripComments('const t = `z-50 ${x}`;'),
		'const t = `z-50 ${x}`;',
	);
	assert.equal(
		stripComments('const u = "https://x/z-50";'),
		'const u = "https://x/z-50";',
	);
});

void test('shared: ascii lowering is ASCII-only', () => {
	assert.equal(asciiLowerCase('Z-Index-É'), 'z-index-É');
});

void test('shared: offsets and ranges use the same 1-based line count', () => {
	const source = 'a\nb\nc';
	assert.equal(lineForOffset(source, 0), 1);
	assert.equal(lineForOffset(source, 2), 2);
	assert.equal(lineForOffset(source, 4), 3);
	assert.equal(isInsideAnyRange(2, [[1, 3]]), true);
	assert.equal(isInsideAnyRange(3, [[1, 3]]), false);
});

void test('shared: a parse failure names its PostCSS reason or message', () => {
	assert.equal(
		cssParseFailureReason({ reason: 'Unclosed block' }),
		'Unclosed block',
	);
	assert.equal(cssParseFailureReason(new Error('boom')), 'boom');
	assert.equal(cssParseFailureReason('plain'), 'plain');
});
