import assert from 'node:assert/strict';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { test } from 'vitest';

import { isDirectRun } from './is-direct-run.ts';

const withArgv1 = (value: string | undefined, run: () => void): void => {
	const originalArgv = process.argv;
	process.argv = value === undefined ? ['node'] : ['node', value];
	try {
		run();
	} finally {
		process.argv = originalArgv;
	}
};

test('isDirectRun is false when the module is imported by a test runner', () => {
	assert.equal(isDirectRun(import.meta.url), false);
});

test('isDirectRun is false when another module is the entry point', () => {
	withArgv1('/tmp/other-script.ts', () => {
		assert.equal(isDirectRun(import.meta.url), false);
	});
});

test('isDirectRun is false when argv[1] is absent', () => {
	withArgv1(undefined, () => {
		assert.equal(isDirectRun(import.meta.url), false);
	});
});

test('isDirectRun is true when argv[1] resolves to this very module', () => {
	withArgv1(fileURLToPath(import.meta.url), () => {
		assert.equal(isDirectRun(import.meta.url), true);
	});
});

test('isDirectRun resolves a relative argv[1]', () => {
	const relativeEntry = relative(process.cwd(), fileURLToPath(import.meta.url));
	withArgv1(relativeEntry, () => {
		assert.equal(isDirectRun(import.meta.url), true);
	});
});
