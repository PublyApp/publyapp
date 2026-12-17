/**
 * Fails when a forbidden harness or model name appears in a tracked file.
 *
 * The list of names is deliberately NOT stored in the repository. It is read
 * from, in order:
 *   1. the file named by `FORBIDDEN_MODEL_NAMES_FILE`;
 *   2. `~/.config/publyapp/forbidden-model-names.txt`.
 * One name per line; blank lines and lines starting with `#` are ignored;
 * a name matches only as a whole token (between non-alphanumeric boundaries),
 * case-insensitive. If FORBIDDEN_MODEL_NAMES_FILE is set but missing the check
 * FAILS; it is skipped with a notice (exit 0) only when the variable is unset
 * and the default file is absent, so CI and fresh clones pass.
 *
 * `exemptPaths` lists files (paths only, never names) that must keep names until
 * the external closure validator accepts generic routes (#2734). It can only
 * shrink: remove entries, never add.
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

export const exemptPaths: readonly string[] = [
	'.ai/project-closure-v1.json',
	'packages/scripts-ts/src/project-closure-adapter.test.ts',
];

export type ForbiddenNameFinding = { file: string; line: number };

const escapeRegExp = (value: string): string =>
	value.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

export const buildNamesPattern = (names: readonly string[]): RegExp | null =>
	names.length === 0
		? null
		: new RegExp(
				`(?<![a-z0-9])(?:${names.map((name) => escapeRegExp(name)).join('|')})(?![a-z0-9])`,
				'i',
			);

// Reports file and line only, never the matched name, so the list stays private.
export const findForbiddenNames = (
	files: ReadonlyArray<{ path: string; content: string }>,
	names: readonly string[],
	exempt: readonly string[] = exemptPaths,
): ForbiddenNameFinding[] => {
	const pattern = buildNamesPattern(names);
	const findings: ForbiddenNameFinding[] = [];
	if (pattern === null) {
		return findings;
	}
	for (const file of files) {
		if (exempt.includes(file.path) || file.content.includes('\0')) {
			continue;
		}
		for (const [index, text] of file.content.split('\n').entries()) {
			if (pattern.test(text)) {
				findings.push({ file: file.path, line: index + 1 });
			}
		}
	}
	return findings;
};

export type NamesFileResolution =
	| { kind: 'found'; path: string }
	| { kind: 'skip' }
	| { kind: 'missing-explicit'; path: string };

export const resolveNamesFile = (
	env: Record<string, string | undefined> = process.env,
	exists: (candidate: string) => boolean = existsSync,
): NamesFileResolution => {
	const explicit = env.FORBIDDEN_MODEL_NAMES_FILE;
	if (explicit) {
		if (!exists(explicit)) {
			return { kind: 'missing-explicit', path: explicit };
		}
		return { kind: 'found', path: explicit };
	}
	if (!exists(defaultNamesFile)) {
		return { kind: 'skip' };
	}
	return { kind: 'found', path: defaultNamesFile };
};

if (isDirectRun(import.meta.url)) {
	const resolution = resolveNamesFile();
	if (resolution.kind === 'missing-explicit') {
		console.error(
			`FORBIDDEN_MODEL_NAMES_FILE is set but the file does not exist: ${resolution.path}`,
		);
		process.exit(1);
	}
	if (resolution.kind === 'skip') {
		console.log(
			'Forbidden model names check skipped: no names file (set FORBIDDEN_MODEL_NAMES_FILE or create ~/.config/publyapp/forbidden-model-names.txt).',
		);
	} else {
		const names = parseForbiddenNames(readFileSync(resolution.path, 'utf8'));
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
