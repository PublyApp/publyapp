import assert from 'node:assert/strict';
import test from 'node:test';

import { scanHtmlStyleEscapes } from './html-style-escapes.ts';

void test('html escapes: a static <style> with a raw z-index is reported', () => {
	const escapes = scanHtmlStyleEscapes(
		'<style>.x { z-index: 50; }</style>',
		null,
	);
	assert.equal(escapes.length, 1);
	assert.equal(escapes[0]?.ruleId, 'z-index-style-element-shipped');
	assert.equal(escapes[0]?.source, '<style>.x { z-index: 50; }</style>');
});

void test('html escapes: a static <style> without a z-index stays clean', () => {
	assert.deepEqual(
		scanHtmlStyleEscapes('<style>.x { color: red; }</style>', null),
		[],
	);
});

void test('html escapes: a scale var passes the compiled walk', () => {
	assert.deepEqual(
		scanHtmlStyleEscapes(
			'<style>.x { z-index: var(--publy-z-menu); }</style>',
			null,
		),
		[],
	);
});

void test('html escapes: an unterminated <style> still ships its CSS', () => {
	const escapes = scanHtmlStyleEscapes('<style>.x { z-index: 50; }', null);
	assert.equal(escapes.length, 1);
	assert.equal(escapes[0]?.ruleId, 'z-index-style-element-shipped');
});

void test('html escapes: a stylesheet link is opaque, an icon link is inert', () => {
	const links = scanHtmlStyleEscapes(
		'<link rel="stylesheet" href="/x.css">',
		null,
	);
	assert.equal(links.length, 1);
	assert.equal(links[0]?.ruleId, 'z-index-opaque-stylesheet-link');
	assert.deepEqual(
		scanHtmlStyleEscapes('<link rel="icon" href="/x.png">', null),
		[],
	);
});

void test('html escapes: style escapes come before link escapes', () => {
	const escapes = scanHtmlStyleEscapes(
		'<style>.x { z-index: 50; }</style><link rel="stylesheet" href="/x.css">',
		null,
	);
	assert.deepEqual(
		escapes.map((escape) => escape.ruleId),
		['z-index-style-element-shipped', 'z-index-opaque-stylesheet-link'],
	);
});
