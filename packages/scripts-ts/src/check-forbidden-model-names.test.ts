import assert from 'node:assert/strict';

import { test } from 'vitest';

import {
	exemptPaths,
	findForbiddenNames,
	parseForbiddenNames,
	resolveNamesFile,
} from './check-forbidden-model-names.ts';

test('parses names, ignoring blanks and comments, lowercased', () => {
	assert.deepEqual(
		parseForbiddenNames('# note\n\nAcme-Model\n  other-tool  \n'),
		['acme-model', 'other-tool'],
	);
});

test('reports file and line without exposing the name', () => {
	const findings = findForbiddenNames(
		[
			{ path: 'a.md', content: 'fine\nuses ACME-model here\n' },
			{ path: 'b.md', content: 'clean' },
		],
		['acme-model'],
	);
	assert.deepEqual(findings, [{ file: 'a.md', line: 2 }]);
});

test('skips binary content', () => {
	assert.deepEqual(
		findForbiddenNames(
			[{ path: 'x.bin', content: 'acme-model\0' }],
			['acme-model'],
		),
		[],
	);
});

test('matches whole tokens only', () => {
	const names = ['acme-model'];
	assert.deepEqual(
		findForbiddenNames(
			[{ path: 'a.ts', content: 'decodeacme-modelx()' }],
			names,
		),
		[],
	);
	assert.deepEqual(
		findForbiddenNames(
			[{ path: 'a.ts', content: 'use `ACME-model` or v2-acme-model-spark' }],
			names,
		),
		[{ file: 'a.ts', line: 1 }],
	);
	assert.deepEqual(
		findForbiddenNames([{ path: 'a.ts', content: 'unacme' }], ['acme']),
		[],
	);
});

test('exempt paths are skipped', () => {
	const files = [{ path: 'keep.json', content: 'acme-model' }];
	assert.deepEqual(
		findForbiddenNames(files, ['acme-model'], ['keep.json']),
		[],
	);
	assert.equal(findForbiddenNames(files, ['acme-model'], []).length, 1);
});

test('exempt list holds paths only', () => {
	for (const entry of exemptPaths) {
		assert.match(entry, /^[\w./-]+$/);
	}
});

test('names file resolution: found, skip, explicit-missing fails', () => {
	const none = () => false;
	const all = () => true;
	assert.deepEqual(resolveNamesFile({}, none), { kind: 'skip' });
	assert.deepEqual(
		resolveNamesFile({ FORBIDDEN_MODEL_NAMES_FILE: '/x' }, all),
		{
			kind: 'found',
			path: '/x',
		},
	);
	assert.deepEqual(
		resolveNamesFile({ FORBIDDEN_MODEL_NAMES_FILE: '/x' }, none),
		{
			kind: 'missing-explicit',
			path: '/x',
		},
	);
	assert.equal(resolveNamesFile({}, all).kind, 'found');
});
