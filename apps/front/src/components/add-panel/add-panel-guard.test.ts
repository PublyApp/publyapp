import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from 'vitest';

const SRC = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

// A drawer whose files list checkboxes or switches of their own is an « add
// something to this view » screen written by hand (#3093): it must be the
// AddPanel (components/add-panel). These drawers hold a list of settings, not
// things to add; a new entry needs a reason.
const NOT_ADD_SCREENS: ReadonlySet<string> = new Set([
	'components/marketing/cookie-prefs-drawer.tsx',
	// Forms with an option of their own (a filter, a destination, a setting), not lists of things to add to the view.
	'routes/authed/staff/jobs/queue.tsx',
	'routes/authed/tenant/posts/_create-post-drawer.tsx',
	'routes/authed/tenant/settings/_bluesky-connect-drawer.tsx',
	// KNOWN EXCEPTION, to remove: the accounts import is an add screen still written by hand; the next PR moves it to the panel.
	'routes/authed/tenant/settings/_aggregator-import-drawer.tsx',
]);

const DRAWER = "from '~/components/ui/drawer'";
const ADD_SCREEN_SIGNS =
	/from '(?:~\/components\/ui|@radandevist\/radan-ui)\/(?:checkbox|switch)'|\bFieldCheckbox|\bFieldSwitch/;
const LOCAL_IMPORT = /from '(\.{1,2}\/[^']+)'/g;

/** The source of a file and of every file it imports by a relative path: a
 * drawer keeps its picker, and the picker its checkboxes, in other files.
 * Limits: `~/` imports are not followed, and rows made of plain buttons or
 * native checkboxes are not seen. Each new form with an option needs a line in
 * the list above; past about ten names, drop the guard and leave it to review. */
const sourceWithLocalImports = (
	file: string,
	seen = new Set<string>(),
): string => {
	if (seen.has(file)) {
		return '';
	}
	seen.add(file);
	const source = readFileSync(file, 'utf8');
	const imported = [...source.matchAll(LOCAL_IMPORT)]
		.flatMap(([, spec]) =>
			['.tsx', '.ts'].map((ext) =>
				path.resolve(path.dirname(file), `${spec}${ext}`),
			),
		)
		.filter((candidate) => existsSync(candidate));

	return [
		source,
		...imported.map((candidate) => sourceWithLocalImports(candidate, seen)),
	].join('\n');
};

/** The drawer files (relative to `root`) that list checkboxes or switches of their own. */
export const findHandWrittenAddScreens = (root: string): string[] =>
	(readdirSync(root, { recursive: true, encoding: 'utf8' }) as string[])
		.filter(
			(file) =>
				file.endsWith('.tsx') &&
				!file.endsWith('.test.tsx') &&
				!file.startsWith(`components${path.sep}ui${path.sep}`),
		)
		.filter((file) =>
			readFileSync(path.join(root, file), 'utf8').includes(DRAWER),
		)
		.filter((file) =>
			ADD_SCREEN_SIGNS.test(sourceWithLocalImports(path.join(root, file))),
		)
		.map((file) => file.split(path.sep).join('/'));

test('no drawer lists checkboxes or switches of its own: adding to the view is the AddPanel', () => {
	expect(
		findHandWrittenAddScreens(SRC).filter((file) => !NOT_ADD_SCREENS.has(file)),
	).toEqual([]);
});

test('the guard sees a drawer whose picker and checkboxes are in other files', () => {
	// The shape of the old « link organizations » screen: drawer -> picker -> parts -> checkbox.
	const root = mkdtempSync(path.join(tmpdir(), 'add-guard-'));
	mkdirSync(path.join(root, 'routes'));
	const write = (name: string, body: string) =>
		writeFileSync(path.join(root, 'routes', name), body);
	write(
		'old-drawer.tsx',
		`import { Drawer } from '~/components/ui/drawer';\nimport { Picker } from './picker';\n`,
	);
	write('picker.tsx', `import { Row } from './parts';\n`);
	write(
		'parts.tsx',
		`import { Checkbox } from '@radandevist/radan-ui/checkbox';\n`,
	);
	write(
		'plain-drawer.tsx',
		`import { Drawer } from '~/components/ui/drawer';\nimport { Body } from './body';\n`,
	);
	write('body.tsx', `export const Body = () => null;\n`);

	expect(findHandWrittenAddScreens(root)).toEqual(['routes/old-drawer.tsx']);
});
