import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { test } from 'vitest';

import { writeFixtureFile } from './write-fixture.ts';

const withTempRoot = async (
	run: (rootDir: string) => Promise<void>,
): Promise<void> => {
	const rootDir = await mkdtemp(path.join(os.tmpdir(), 'write-fixture-'));
	try {
		await run(rootDir);
	} finally {
		await rm(rootDir, { recursive: true, force: true });
	}
};

test('creates missing parent directories and writes the contents', async () => {
	await withTempRoot(async (rootDir) => {
		await writeFixtureFile(
			rootDir,
			'src/nested/file.ts',
			'export const a = 1;\n',
		);

		assert.equal(
			await readFile(path.join(rootDir, 'src/nested/file.ts'), 'utf8'),
			'export const a = 1;\n',
		);
	});
});

test('defaults to an empty file when no contents are given', async () => {
	await withTempRoot(async (rootDir) => {
		await writeFixtureFile(rootDir, 'empty.txt');

		assert.equal(await readFile(path.join(rootDir, 'empty.txt'), 'utf8'), '');
	});
});

test('overwrites an existing fixture', async () => {
	await withTempRoot(async (rootDir) => {
		await writeFixtureFile(rootDir, 'same.txt', 'first');
		await writeFixtureFile(rootDir, 'same.txt', 'second');

		assert.equal(
			await readFile(path.join(rootDir, 'same.txt'), 'utf8'),
			'second',
		);
	});
});
