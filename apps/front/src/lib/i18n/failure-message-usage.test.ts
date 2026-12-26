import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from 'vitest';

const srcDir = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const repoRoot = path.resolve(srcDir, '../../..');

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

/** Code only: a word in a comment or a string must not decide a guard. */
const codeOf = (file: string): string =>
	readFileSync(file, 'utf8')
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.replace(/(^|[^:])\/\/.*$/gm, '$1');

const offendersOf = (isOffender: (code: string, file: string) => boolean) =>
	sourceFiles(srcDir)
		.filter((file) => isOffender(codeOf(file), file))
		.map((file) => path.relative(srcDir, file));

// Screens still on the bare helper: the next change moves them to the wrapper.
const NOT_YET_MOVED = [
	'_invite-user-drawer.tsx',
	'_role-form-drawer.tsx',
	'_change-email-dialog.tsx',
	'_edit-submit-handler.ts',
	'_create-post-drawer.tsx',
];

// The wrapper is the only place that words a server refusal for the screen.
test('no screen imports getFailureMessage: refusals go through getLocalizedFailureMessage', () => {
	const offenders = offendersOf(
		(code, file) =>
			/\bgetFailureMessage\b/.test(code) &&
			!file.endsWith(path.join('i18n', 'localized-failure-message.ts')) &&
			!NOT_YET_MOVED.some((name) => file.endsWith(path.sep + name)),
	);

	expect(offenders).toEqual([]);
});

// Every key the API can send has an English and a French sentence.
test('every response key of the API has a non-empty en and fr translation', () => {
	const jsonDir = path.join(repoRoot, 'packages/shared-ts/src/lib/i18n/json');
	const read = (language: string): Record<string, unknown> =>
		JSON.parse(
			readFileSync(
				path.join(jsonDir, `response-message.${language}.json`),
				'utf8',
			),
		);
	const en = read('en');
	const fr = read('fr');
	const generated = readFileSync(
		path.join(repoRoot, 'apps/api/Localization/ResponseKeys.g.cs'),
		'utf8',
	);
	const keys = [...generated.matchAll(/new\("([^"]+)"\)/g)].map(
		(match) => match[1]!,
	);
	const isMissing = (bundle: Record<string, unknown>, key: string) =>
		typeof bundle[key] !== 'string' || bundle[key].trim() === '';

	expect(keys.length).toBeGreaterThan(0);
	expect(keys.filter((key) => isMissing(en, key))).toEqual([]);
	expect(keys.filter((key) => isMissing(fr, key))).toEqual([]);
	// A key added to the JSON but not generated would never reach a screen.
	expect(Object.keys(en).filter((key) => !keys.includes(key))).toEqual([]);
});

// A refusal sent under a generic status key has no sentence of its own: outside
// English the screen can only say its own line. A cause a user can act on gets a
// key of its own (en + fr); do not add to this count, lower it when one is fixed.
const GENERIC_KEY_USES_IN_API = 208;

test('the API does not send more refusals under generic status keys', () => {
	const apiDir = path.join(repoRoot, 'apps/api');
	const apiFiles = (dir: string): string[] =>
		readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				return apiFiles(full);
			}
			return entry.name.endsWith('.cs') && !entry.name.endsWith('.Spec.cs')
				? [full]
				: [];
		});
	const generic =
		/ResponseKeys\.(UnprocessableEntity|BadRequest|Forbidden|NotFound|Unauthorized|InternalServerError|RequestBodyValidationFailed|QueryParametersValidationFailed|RequestBodyMissing|QueryParametersMissing)\b/g;
	const uses = ['Modules', 'Lib']
		.flatMap((dir) => apiFiles(path.join(apiDir, dir)))
		.reduce(
			(total, file) =>
				total + (readFileSync(file, 'utf8').match(generic)?.length ?? 0),
			0,
		);

	expect(uses).toBeLessThanOrEqual(GENERIC_KEY_USES_IN_API);
});
