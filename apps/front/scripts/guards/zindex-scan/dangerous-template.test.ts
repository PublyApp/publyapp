import assert from 'node:assert/strict';
import test from 'node:test';

import { ts } from 'ts-morph';

import { collectDangerousTemplateViolations } from './dangerous-template.ts';

const sourceFileFor = (source: string) =>
	ts.createSourceFile(
		'fixture.tsx',
		source,
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TSX,
	);

const violationsFor = (
	source: string,
	suppressionRanges: ReadonlyArray<readonly [number, number]> = [],
) =>
	collectDangerousTemplateViolations({
		sourceFile: sourceFileFor(source),
		content: source,
		relativePath: 'fixture.tsx',
		suppressionRanges,
	});

void test('dangerous templates: a z- substitution boundary is reported', () => {
	const violations = violationsFor('const c = `z-${level}`;');
	assert.equal(violations.length, 1);
	assert.equal(violations[0]?.ruleId, 'z-index-utility-not-on-scale');
	assert.equal(violations[0]?.file, 'fixture.tsx');
	assert.equal(violations[0]?.line, 1);
	assert.equal(violations[0]?.source, '`z-${level}`');
});

void test('dangerous templates: arbitrary-property and negative spellings are reported', () => {
	assert.equal(violationsFor('const c = `z-[${value}]`;').length, 1);
	assert.equal(violationsFor('const c = `-z-${value}`;').length, 1);
	assert.equal(violationsFor('const c = `z-(${value})`;').length, 1);
});

void test('dangerous templates: a mid-word z- is not a token boundary', () => {
	assert.deepEqual(violationsFor('const c = `foo-z-${level}`;'), []);
	assert.deepEqual(violationsFor('const c = `az-${level}`;'), []);
});

void test('dangerous templates: a suppressed occurrence is ignored', () => {
	const source = 'const c = `z-${level}`;';
	const start = source.indexOf('`');
	assert.deepEqual(violationsFor(source, [[start, source.length]]), []);
});
