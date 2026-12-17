import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { test } from 'vitest';

import { isDirectRun, isDirectRunOn } from './is-direct-run.ts';

const withArgv1 = (value: string | undefined, run: () => void): void => {
	const originalArgv = process.argv;
	process.argv = value === undefined ? ['node'] : ['node', value];
	try {
		run();
	} finally {
		process.argv = originalArgv;
	}
};

const identity = (value: string): string => value;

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

test('isDirectRun follows a symlinked entry path to the real module', () => {
	const directory = mkdtempSync(join(tmpdir(), 'is-direct-run-'));
	const symlink = join(directory, 'entry.ts');
	try {
		symlinkSync(fileURLToPath(import.meta.url), symlink);
		withArgv1(symlink, () => {
			assert.equal(isDirectRun(import.meta.url), true);
		});
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

test('isDirectRunOn compares canonicalised paths on posix', () => {
	assert.equal(
		isDirectRunOn('/tmp/a/entry.ts', '/tmp/b/entry.ts', 'linux', identity),
		false,
	);
	assert.equal(
		isDirectRunOn('/tmp/a/entry.ts', '/tmp/a/entry.ts', 'linux', identity),
		true,
	);
});

test('isDirectRunOn case-folds paths on win32 only', () => {
	assert.equal(
		isDirectRunOn(
			'C:\\repo\\entry.ts',
			'c:\\repo\\entry.ts',
			'win32',
			identity,
		),
		true,
	);
	assert.equal(
		isDirectRunOn(
			'C:\\repo\\entry.ts',
			'c:\\repo\\entry.ts',
			'linux',
			identity,
		),
		false,
	);
});

test('isDirectRunOn passes both paths through the injected canonicaliser', () => {
	const canonicalise = (value: string): string =>
		value === '/alias/entry.ts' ? '/real/entry.ts' : value;

	assert.equal(
		isDirectRunOn('/real/entry.ts', '/alias/entry.ts', 'linux', canonicalise),
		true,
	);
});
