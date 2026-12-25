import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from 'vitest';

const srcDir = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

const sourceFiles = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			return sourceFiles(full);
		}
		if (/\.test\.tsx?$/.test(entry.name) || !/\.tsx?$/.test(entry.name)) {
			return [];
		}
		return [full];
	});

// A server refusal shown to the user goes through `getLocalizedFailureMessage`;
// the raw `getFailureMessage` only stays where the caller hands it its own
// `translate` (the hook-based screens) or in the wrapper itself.
test('no screen words a server refusal with the bare getFailureMessage', () => {
	const offenders = sourceFiles(srcDir)
		.filter((file) => {
			const source = readFileSync(file, 'utf8');
			return (
				/\bgetFailureMessage\(/.test(source) &&
				!/\btranslate\b/.test(source) &&
				!file.endsWith(path.join('i18n', 'localized-failure-message.ts'))
			);
		})
		.map((file) => path.relative(srcDir, file));

	expect(offenders).toEqual([]);
});
