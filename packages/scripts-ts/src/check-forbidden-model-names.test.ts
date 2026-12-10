import assert from 'node:assert/strict';

import { test } from 'vitest';

import {
	findForbiddenNames,
	parseForbiddenNames,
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
