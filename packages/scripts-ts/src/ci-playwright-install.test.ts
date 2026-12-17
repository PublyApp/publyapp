import assert from 'node:assert/strict';

import { test } from 'vitest';

import {
	INSTALL_ATTEMPTS,
	installChromium,
	missingLibraries,
	systemLibsPresent,
} from './ci-playwright-install.ts';

const noSleep = () => {};

test('missingLibraries lists only unresolved libraries', () => {
	const out =
		'\tlibc.so.6 => /lib/libc.so.6 (0x1)\n\tlibnss3.so => not found\n';
	assert.deepEqual(missingLibraries(out), ['libnss3.so']);
});

test('systemLibsPresent is false when no browser binary exists', () => {
	assert.equal(
		systemLibsPresent('/nonexistent-ms-playwright', () => []),
		false,
	);
});

test('apt is skipped when the libraries are present', () => {
	const calls: string[][] = [];
	const status = installChromium(
		(args) => {
			calls.push(args);
			return 0;
		},
		{ libsPresent: () => true, sleep: noSleep },
	);
	assert.equal(status, 0);
	assert.deepEqual(calls, [['install', 'chromium']]);
});

test('install-deps runs, retried, only when libraries are missing', () => {
	const sleeps: number[] = [];
	let depsTries = 0;
	const status = installChromium(
		(args) => {
			if (args[0] === 'install-deps') {
				depsTries += 1;
				return depsTries < 3 ? 100 : 0;
			}
			return 0;
		},
		{ libsPresent: () => false, sleep: (s) => sleeps.push(s) },
	);
	assert.equal(status, 0);
	assert.equal(depsTries, 3);
	assert.deepEqual(sleeps, [5, 15]);
});

test('a persistent failure is reported after the bounded attempts', () => {
	let tries = 0;
	const status = installChromium(
		() => {
			tries += 1;
			return 100;
		},
		{ libsPresent: () => false, sleep: noSleep },
	);
	assert.equal(status, 100);
	assert.equal(tries, INSTALL_ATTEMPTS);
});
