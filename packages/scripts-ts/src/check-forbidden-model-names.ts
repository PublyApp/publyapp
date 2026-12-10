/**
 * Fails when a forbidden harness or model name appears in a tracked file.
 *
 * The list of names is deliberately NOT stored in the repository. It is read
 * from, in order:
 *   1. the file named by `FORBIDDEN_MODEL_NAMES_FILE`;
 *   2. `~/.config/publyapp/forbidden-model-names.txt`.
 * One name per line; blank lines and lines starting with `#` are ignored;
 * matching is a case-insensitive substring search. When neither file exists,
 * the check is skipped with a notice (exit 0), so CI and fresh clones pass.
 *
 * Usage: node ./packages/scripts-ts/src/check-forbidden-model-names.ts
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { isDirectRun } from './is-direct-run.ts';

export const defaultNamesFile = path.join(
	os.homedir(),
	'.config',
	'publyapp',
	'forbidden-model-names.txt',
);

export const parseForbiddenNames = (content: string): string[] =>
	content
		.split('\n')
		.map((line) => line.trim().toLowerCase())
		.filter((line) => line !== '' && !line.startsWith('#'));

export type ForbiddenNameFinding = { file: string; line: number };

// Reports file and line only, never the matched name, so the list stays private.
export const findForbiddenNames = (
	files: ReadonlyArray<{ path: string; content: string }>,
	names: readonly string[],
): ForbiddenNameFinding[] => {
	const findings: ForbiddenNameFinding[] = [];
	for (const file of files) {
		if (file.content.includes('\0')) {
			continue;
		}
		const lines = file.content.toLowerCase().split('\n');
		for (const [index, text] of lines.entries()) {
			if (names.some((name) => text.includes(name))) {
				findings.push({ file: file.path, line: index + 1 });
			}
		}
	}
	return findings;
};

const resolveNamesFile = (): string | null => {
	const candidate = process.env.FORBIDDEN_MODEL_NAMES_FILE || defaultNamesFile;
	return existsSync(candidate) ? candidate : null;
};

if (isDirectRun(import.meta.url)) {
	const namesFile = resolveNamesFile();
	if (namesFile === null) {
		console.log(
			'Forbidden model names check skipped: no names file (set FORBIDDEN_MODEL_NAMES_FILE or create ~/.config/publyapp/forbidden-model-names.txt).',
		);
	} else {
		const names = parseForbiddenNames(readFileSync(namesFile, 'utf8'));
		const tracked = execFileSync('git', ['ls-files', '-z'], {
			maxBuffer: 64 * 1024 * 1024,
		})
			.toString('utf8')
			.split('\0')
			.filter((entry) => entry !== '' && existsSync(entry));
		const files = tracked.map((entry) => ({
			path: entry,
			content: readFileSync(entry, 'utf8'),
		}));
		const findings = findForbiddenNames(files, names);
		if (findings.length > 0) {
			console.error('Forbidden harness or model names found in tracked files:');
			for (const finding of findings) {
				console.error(`- ${finding.file}:${finding.line}`);
			}
			process.exit(1);
		}
		console.log(
			`No forbidden model names found (${names.length} names checked).`,
		);
	}
}
