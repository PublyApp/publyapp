import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';

import { Scanner } from '@tailwindcss/oxide';

import {
	classifyZUtility,
	collectCssSuppressionRanges,
	scanZIndexFile,
} from '../check-zindex-guard.ts';
import {
	collectApplyDirectiveViolations,
	collectClassDeliveryViolations,
	scanClassDelivery,
} from './class-delivery.ts';
import { collectSuppressionRanges } from './suppression.ts';

const scanner = new Scanner({ sources: [] });

const guardFor = (
	relativePath: string,
	content: string,
	options: {
		productionCandidates?: ReadonlySet<string> | null;
		checkClassDelivery?: boolean;
	} = {},
) =>
	scanZIndexFile({
		scanner,
		relativePath,
		content,
		productionCandidates: options.productionCandidates ?? null,
		checkClassDelivery: options.checkClassDelivery,
	});

const suppressionFor = (relativePath: string, content: string) =>
	collectSuppressionRanges(path.extname(relativePath), relativePath, content);

const sliceFor = (
	relativePath: string,
	content: string,
	options: {
		productionCandidates?: ReadonlySet<string> | null;
		checkClassDelivery?: boolean;
	} = {},
) =>
	scanClassDelivery({
		scanner,
		relativePath,
		content,
		canonicalScaleTokens: null,
		productionCandidates: options.productionCandidates ?? null,
		suppressionRanges: suppressionFor(relativePath, content),
		classify: classifyZUtility,
		checkClassDelivery: options.checkClassDelivery,
	});

const assertSameAsGuard = (
	relativePath: string,
	content: string,
	options: {
		productionCandidates?: ReadonlySet<string> | null;
		checkClassDelivery?: boolean;
	} = {},
) => {
	assert.deepEqual(
		sliceFor(relativePath, content, options),
		guardFor(relativePath, content, options),
		`slice and scanZIndexFile differ for ${relativePath}: ${content}`,
	);
};

void test('class delivery: a raw utility in a TSX className matches scanZIndexFile', () => {
	const content = 'export const view = <div className="z-50" />;';
	assertSameAsGuard('fixture.tsx', content);
	assert.deepEqual(
		sliceFor('fixture.tsx', content).map((v) => v.source),
		['z-50'],
	);
	// The other sheet chunk holds only the focus layer.
	const web =
		'node_modules/@radandevist/radan-ui/dist/web/_chunks/sheet.web-zCNC3ac5.js';
	assert.deepEqual(sliceFor(web, 'x = "focus-visible:z-[2]";'), []);
	assert.deepEqual(
		sliceFor(web, 'x = "z-10";').map((v) => v.source),
		['z-10'],
	);
});

void test('class delivery: a scale-tier utility stays clean', () => {
	assertSameAsGuard(
		'fixture.tsx',
		'export const view = <div className="z-(--publy-z-menu)" />;',
	);
});

void test('class delivery: production candidate membership matches scanZIndexFile', () => {
	const content = 'export const view = <div className="z-50" />;';
	assertSameAsGuard('fixture.tsx', content, {
		productionCandidates: new Set<string>(),
	});
	assertSameAsGuard('fixture.tsx', content, {
		productionCandidates: new Set(['z-50']),
	});
});

void test('class delivery: comments and string data do not produce violations', () => {
	const content = [
		'// z-50 in a comment',
		'const data = "z-50";',
		'export const view = <div className="px-2" />;',
	].join('\n');
	assertSameAsGuard('fixture.tsx', content);
});

void test('class delivery: a quoted CSS string suppresses its candidate', () => {
	const content = '[data-example="z-50"] { color: red; }';
	assertSameAsGuard('fixture.css', content);
	assert.deepEqual(sliceFor('fixture.css', content), []);
});

void test('class delivery: a literal type suppresses its candidate', () => {
	const content = "type Layer = 'z-50';";
	assertSameAsGuard('fixture.tsx', content);
	assert.deepEqual(sliceFor('fixture.tsx', content), []);
});

void test('class delivery: a non-class JSX attribute suppresses its candidate', () => {
	const content = 'export const view = <div data-example="z-50" />;';
	assertSameAsGuard('fixture.tsx', content);
	assert.deepEqual(sliceFor('fixture.tsx', content), []);
});

void test('apply directives: the last token the extractor drops is still caught', () => {
	const content = '.card { @apply rounded-lg z-50; }';
	assertSameAsGuard('fixture.css', content);
	const [violation] = sliceFor('fixture.css', content);
	assert.equal(violation?.line, 1);
	assert.equal(violation?.source, '@apply rounded-lg z-50');
});

void test('apply directives: several raw tokens and a scale tier match scanZIndexFile', () => {
	assertSameAsGuard(
		'fixture.css',
		'.a { @apply z-10 z-(--publy-z-menu); }\n.b { @apply z-50; }',
	);
});

void test('apply directives: a scale-only directive stays clean', () => {
	assertSameAsGuard(
		'fixture.css',
		'.a { @apply z-(--publy-z-menu) z-(--publy-z-raised); }',
	);
});

void test('checkClassDelivery=false disables both components, like scanZIndexFile', () => {
	const content = '.card { @apply z-50; }';
	assertSameAsGuard('fixture.css', content, { checkClassDelivery: false });
	assert.deepEqual(
		sliceFor('fixture.css', content, { checkClassDelivery: false }),
		[],
	);
});

void test('suppression ranges: quoted strings only, escapes included', () => {
	assert.deepEqual(
		collectCssSuppressionRanges(`a[href*="z-50"] { content: 'x\\'y'; }`),
		[
			[8, 14],
			[27, 33],
		],
	);
});

void test('collectClassDeliveryViolations: violation fields are the guard fields', () => {
	const content =
		'export const view = <div className="z-50" />;\nexport const x = 1;';
	const deCommented = content;
	const positions = scanner.getCandidatesWithPositions({
		file: 'fixture.tsx',
		content: deCommented,
		extension: 'tsx',
	});
	const violations: ReturnType<typeof scanClassDelivery> = [];
	collectClassDeliveryViolations({
		violations,
		positions,
		canonicalScaleTokens: null,
		productionCandidates: null,
		suppressionRanges: [],
		relativePath: 'fixture.tsx',
		deCommented,
		classify: classifyZUtility,
	});
	assert.deepEqual(violations, guardFor('fixture.tsx', content));
});

void test('collectApplyDirectiveViolations: the directive offset drives the line', () => {
	const deCommented = '.a {\n  color: red;\n  @apply z-50;\n}';
	const violations: ReturnType<typeof scanClassDelivery> = [];
	collectApplyDirectiveViolations({
		violations,
		deCommented,
		canonicalScaleTokens: null,
		relativePath: 'fixture.css',
		classify: classifyZUtility,
	});
	assert.deepEqual(violations, [
		{
			ruleId: 'z-index-utility-not-on-scale',
			message:
				'raw z-index utility `z-50` in @apply does not route through ' +
				'the `--publy-z-*` scale.',
			file: 'fixture.css',
			line: 3,
			source: '@apply z-50',
		},
	]);
});

void test('class delivery: a layer the shared frame draws is allowed in its own file only', () => {
	const frame = 'node_modules/@radandevist/radan-ui/dist/web/app-shell.js';
	const content = 'export const rail = "relative z-(--rail-layer,1) hidden";';

	assert.deepEqual(sliceFor(frame, content), []);
	// The same utility anywhere else in the app is still raw.
	assert.deepEqual(
		sliceFor('src/components/rail.js', content).map((v) => v.source),
		['z-(--rail-layer,1)'],
	);
	// Another utility in the frame's file is not covered by the review.
	assert.deepEqual(
		sliceFor(frame, 'export const x = "z-50";').map((v) => v.source),
		['z-50'],
	);
});

void test('class delivery: the phone drawer layer is allowed in the library sheet chunk only', () => {
	const sheet =
		'node_modules/@radandevist/radan-ui/dist/web/_chunks/sheet.variants-CCcBy_VG.js';
	const content = 'export const s = "fixed z-(--sheet-layer,50) z-10";';

	assert.deepEqual(sliceFor(sheet, content), []);
	assert.deepEqual(
		sliceFor('src/components/sheet.js', content).map((v) => v.source),
		['z-(--sheet-layer,50)', 'z-10'],
	);
	assert.deepEqual(
		sliceFor(sheet, 'export const x = "z-50";').map((v) => v.source),
		['z-50'],
	);
});
