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

/** Code only: a word in a comment must not decide a guard. */
const codeOf = (file: string): string =>
	readFileSync(file, 'utf8')
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.replace(/(^|[^:])\/\/.*$/gm, '$1');

// `useBlocker` arms the browser's leave prompt for the whole life of the
// route unless told otherwise: every use says when.
test('every useBlocker call sets enableBeforeUnload', () => {
	const offenders = sourceFiles(srcDir)
		.filter((file) => {
			const code = codeOf(file);
			return (
				/\buseBlocker\(/.test(code) && !/enableBeforeUnload\s*:/.test(code)
			);
		})
		.map((file) => path.relative(srcDir, file));

	expect(offenders).toEqual([]);
});
