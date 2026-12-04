import assert from 'node:assert/strict';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { test } from 'vitest';

import { repoRoot } from './repo-root.ts';

const here = dirname(fileURLToPath(import.meta.url));

test('repoRoot is the absolute monorepo root, resolved from the module URL', () => {
	assert.equal(repoRoot(), resolve(here, '../../..'));
	assert.ok(isAbsolute(repoRoot()));
	assert.equal(repoRoot(), resolve(repoRoot()));
});

test('repoRoot does not depend on the working directory', () => {
	const originalCwd = process.cwd();
	const before = repoRoot();
	try {
		process.chdir(here);
		assert.equal(repoRoot(), before);
	} finally {
		process.chdir(originalCwd);
	}
});
