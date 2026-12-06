import assert from 'node:assert/strict';

import { test } from 'vitest';

import { runCommand } from './command-runner.ts';

test('a non-zero child status and its stderr reach the caller', () => {
	const result = runCommand(
		process.execPath,
		['-e', 'process.stderr.write("boom"); process.exit(3)'],
		{ capture: true },
	);

	assert.equal(result.error, undefined);
	assert.equal(result.status, 3);
	assert.match(result.stderr, /boom/);
});

test('captured stdout is handed back verbatim', () => {
	const result = runCommand(
		process.execPath,
		['-e', 'process.stdout.write("ok")'],
		{
			capture: true,
		},
	);

	assert.equal(result.status, 0);
	assert.equal(result.stdout, 'ok');
});
