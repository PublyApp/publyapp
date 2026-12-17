import assert from 'node:assert/strict';
import test from 'node:test';

import {
	collectCssSuppressionRanges,
	collectScriptSuppressionRanges,
	collectSuppressionRanges,
} from './suppression.ts';

const literalRange = (source: string, literal: string): [number, number] => {
	const start = source.indexOf(literal);
	assert.notEqual(start, -1, `fixture does not contain ${literal}`);
	return [start, start + literal.length];
};

void test('script suppression: literal types and template literal types are ranges', () => {
	const source = ["type Tier = 'z-50';", 'type Assigned = `z-${number}`;'].join(
		'\n',
	);
	assert.deepEqual(collectScriptSuppressionRanges('fixture.ts', source), [
		literalRange(source, "'z-50'"),
		literalRange(source, '`z-${number}`'),
	]);
});

void test('script suppression: a non-class JSX attribute is a range, className is not', () => {
	const source = 'export const x = <div data-x="z-50" className="z-10" />;';
	assert.deepEqual(collectScriptSuppressionRanges('fixture.tsx', source), [
		literalRange(source, '"z-50"'),
	]);
});

void test('script suppression: comparison operands and template expressions are ranges', () => {
	const source = [
		"export const same = level === 'z-50' ? 1 : 0;",
		'export const assembled = level === `z-${level}`;',
	].join('\n');
	assert.deepEqual(collectScriptSuppressionRanges('fixture.ts', source), [
		literalRange(source, "'z-50'"),
		literalRange(source, '`z-${level}`'),
	]);
});

void test('script suppression: the `in` operator suppresses only its left literal', () => {
	const source = "export const has = 'z-50' in 'z-10';";
	assert.deepEqual(collectScriptSuppressionRanges('fixture.ts', source), [
		literalRange(source, "'z-50'"),
	]);
});

void test('script suppression: ranges are returned in source order', () => {
	const source = ["type B = 'z-20';", "type A = 'z-10';"].join('\n');
	const ranges = collectScriptSuppressionRanges('fixture.ts', source);
	assert.deepEqual(
		ranges,
		[...ranges].sort((left, right) => left[0] - right[0]),
	);
});

void test('css suppression: quoted strings only, escapes included', () => {
	assert.deepEqual(
		collectCssSuppressionRanges(`a[href*="z-50"] { content: 'x\\'y'; }`),
		[
			[8, 14],
			[27, 33],
		],
	);
});

void test('suppression dispatch: css and scripts have ranges, other files none', () => {
	const jsx = 'export const x = <div data-x="z-50" />;';
	assert.deepEqual(
		collectSuppressionRanges('.tsx', 'fixture.tsx', jsx),
		collectScriptSuppressionRanges('fixture.tsx', jsx),
	);
	assert.deepEqual(
		collectSuppressionRanges('.css', 'fixture.css', 'a[href*="z-50"] {}'),
		collectCssSuppressionRanges('a[href*="z-50"] {}'),
	);
	assert.deepEqual(collectSuppressionRanges('.txt', 'fixture.txt', 'z-50'), []);
});
