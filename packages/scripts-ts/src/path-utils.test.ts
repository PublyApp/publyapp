import assert from 'node:assert/strict';
import { sep } from 'node:path';

import { test } from 'vitest';

import { compareStrings, toPosixPath } from './path-utils.ts';

test('toPosixPath converts the platform separator to a forward slash', () => {
	const nativePath = ['packages', 'scripts-ts', 'src'].join(sep);
	assert.equal(toPosixPath(nativePath), 'packages/scripts-ts/src');
	assert.equal(
		toPosixPath('packages/scripts-ts/src'),
		'packages/scripts-ts/src',
	);
	assert.equal(toPosixPath(''), '');
	assert.equal(toPosixPath('/'), '/');
});

test('toPosixPath is idempotent', () => {
	const nativePath = ['a', 'b'].join(sep);
	const once = toPosixPath(nativePath);
	assert.equal(toPosixPath(once), once);
});

test('compareStrings returns -1, 0 and 1', () => {
	assert.equal(compareStrings('a', 'b'), -1);
	assert.equal(compareStrings('a', 'a'), 0);
	assert.equal(compareStrings('b', 'a'), 1);
});

test('compareStrings orders an array lexicographically', () => {
	const values = ['b', 'a', 'c', 'a', 'B'];
	assert.deepEqual([...values].sort(compareStrings), ['B', 'a', 'a', 'b', 'c']);
});
