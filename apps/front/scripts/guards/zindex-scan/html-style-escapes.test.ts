import assert from 'node:assert/strict';
import test from 'node:test';

import { scanHtmlStyleEscapes } from './html-style-escapes.ts';
import {
	KNOWN_RAW_Z_INDEX_DECLARATIONS,
	type StaticCssChecker,
} from './shared.ts';

const TOKENS = new Set(['--publy-z-menu']);

// The module owns the HTML walk, not the CSS declaration gate: the gate is
// injected by the guard. A local fake keeps this test independent of the real
// app.css scale, so a tier rename cannot break a module test.
const fakeCssChecker: StaticCssChecker = (
	css,
	allowlisted,
	sourceName,
	options,
) => {
	assert.equal(allowlisted, KNOWN_RAW_Z_INDEX_DECLARATIONS);
	assert.equal(sourceName, 'compiled stylesheet');
	const declaration = /z-index:\s*([^;}]+)/i.exec(css)?.[1]?.trim();
	if (declaration == null) {
		return [];
	}
	const token = /^var\((--publy-z-[\w-]+)\)$/.exec(declaration)?.[1];
	if (token != null && options?.canonicalScaleTokens?.has(token) === true) {
		return [];
	}
	return [{ ruleId: 'z-index-probe-raw', message: 'raw' }];
};

const unparseableCssChecker: StaticCssChecker = () => {
	throw Object.assign(new Error('unparseable'), { reason: 'unparseable' });
};

const scan = (html: string, tokens: ReadonlySet<string> | null = TOKENS) =>
	scanHtmlStyleEscapes(html, tokens, fakeCssChecker);

void test('html escapes: a static <style> with a raw z-index is reported', () => {
	const escapes = scan('<style>.x { z-index: 50; }</style>');
	assert.equal(escapes.length, 1);
	assert.equal(escapes[0]?.ruleId, 'z-index-style-element-shipped');
	assert.equal(escapes[0]?.source, '<style>.x { z-index: 50; }</style>');
});

void test('html escapes: a static <style> without a z-index stays clean', () => {
	assert.deepEqual(scan('<style>.x { color: red; }</style>'), []);
});

void test('html escapes: a scale var passes with a non-null token set', () => {
	assert.deepEqual(
		scan('<style>.x { z-index: var(--publy-z-menu); }</style>'),
		[],
	);
});

void test('html escapes: the same scale var is raw with an empty token set', () => {
	const escapes = scan(
		'<style>.x { z-index: var(--publy-z-menu); }</style>',
		new Set<string>(),
	);
	assert.equal(escapes.length, 1);
	assert.equal(escapes[0]?.ruleId, 'z-index-style-element-shipped');
});

void test('html escapes: an unparseable <style> is a named diagnostic', () => {
	const escapes = scanHtmlStyleEscapes(
		'<style><!-- .x { z-index: 50; } --></style>',
		TOKENS,
		unparseableCssChecker,
	);
	assert.equal(escapes.length, 1);
	assert.equal(escapes[0]?.ruleId, 'z-index-unparseable-static-css');
	assert.match(escapes[0]?.message ?? '', /unparseable/);
});

void test('html escapes: an unterminated <style> still ships its CSS', () => {
	const escapes = scan('<style>.x { z-index: 50; }');
	assert.equal(escapes.length, 1);
	assert.equal(escapes[0]?.ruleId, 'z-index-style-element-shipped');
});

void test('html escapes: a stylesheet link is opaque, an icon link is inert', () => {
	const links = scan('<link rel="stylesheet" href="/x.css">');
	assert.equal(links.length, 1);
	assert.equal(links[0]?.ruleId, 'z-index-opaque-stylesheet-link');
	assert.deepEqual(scan('<link rel="icon" href="/x.png">'), []);
});

void test('html escapes: style escapes come before link escapes', () => {
	const escapes = scan(
		'<style>.x { z-index: 50; }</style><link rel="stylesheet" href="/x.css">',
	);
	assert.deepEqual(
		escapes.map((escape) => escape.ruleId),
		['z-index-style-element-shipped', 'z-index-opaque-stylesheet-link'],
	);
});
