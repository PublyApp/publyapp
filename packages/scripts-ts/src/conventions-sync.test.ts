import assert from 'node:assert/strict';
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { test } from 'vitest';

import {
	CONVENTIONS_PACKAGE,
	CONVENTIONS_RULES,
	syncConventions,
} from './conventions-sync.ts';

const createFixture = (version = '0.2.0'): string => {
	const rootDir = mkdtempSync(
		path.join(os.tmpdir(), 'publyapp-conventions-sync-'),
	);
	const packageDir = path.join(
		rootDir,
		'node_modules/@radandevist/conventions',
	);
	mkdirSync(path.join(packageDir, 'rules/architecture'), { recursive: true });
	writeFileSync(
		path.join(packageDir, 'package.json'),
		JSON.stringify({ name: CONVENTIONS_PACKAGE, version }),
	);
	for (const rule of CONVENTIONS_RULES) {
		writeFileSync(
			path.join(packageDir, 'rules/architecture', `${rule}.md`),
			`# ${rule}\n\nBody of ${rule}.\n`,
		);
	}
	return rootDir;
};

test('sync writes every explicit rule copy with the installed version', () => {
	const rootDir = createFixture();

	try {
		const result = syncConventions({ rootDir, check: false });

		assert.equal(result.version, '0.2.0');
		assert.deepEqual(result.written, [
			'docs/conventions/ports-and-adapters.md',
			'docs/conventions/solid.md',
			'docs/conventions/design-patterns.md',
		]);
		for (const rule of CONVENTIONS_RULES) {
			const copy = readFileSync(
				path.join(rootDir, `docs/conventions/${rule}.md`),
				'utf8',
			);
			assert.match(
				copy,
				new RegExp(
					`^<!-- Verbatim copy of ${CONVENTIONS_PACKAGE} 0\\.2\\.0 rules/architecture/${rule}\\.md\\.`,
				),
			);
			assert.ok(copy.endsWith(`# ${rule}\n\nBody of ${rule}.\n`));
		}
	} finally {
		rmSync(rootDir, { recursive: true, force: true });
	}
});

test('check passes when the copies match the installed package', () => {
	const rootDir = createFixture();

	try {
		syncConventions({ rootDir, check: false });
		const result = syncConventions({ rootDir, check: true });

		assert.deepEqual(result.mismatched, []);
	} finally {
		rmSync(rootDir, { recursive: true, force: true });
	}
});

test('check fails and names the drifted copies', () => {
	const rootDir = createFixture();

	try {
		syncConventions({ rootDir, check: false });
		writeFileSync(
			path.join(rootDir, 'docs/conventions/solid.md'),
			'edited by hand\n',
		);
		const result = syncConventions({ rootDir, check: true });

		assert.deepEqual(result.mismatched, ['docs/conventions/solid.md']);
	} finally {
		rmSync(rootDir, { recursive: true, force: true });
	}
});

test('fails when the conventions package is missing', () => {
	const rootDir = mkdtempSync(
		path.join(os.tmpdir(), 'publyapp-conventions-missing-'),
	);

	try {
		assert.throws(
			() => syncConventions({ rootDir, check: true }),
			/missing.*pnpm install/s,
		);
	} finally {
		rmSync(rootDir, { recursive: true, force: true });
	}
});
