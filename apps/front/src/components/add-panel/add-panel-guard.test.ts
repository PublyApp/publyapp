import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from 'vitest';

const SRC = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

// A drawer that holds its own list of checkboxes or switches is an « add
// something to this view » screen written by hand (#3093): it must be the
// AddPanel (components/add-panel). These drawers hold a list of settings, not
// things to add; a new entry needs a reason.
const NOT_ADD_SCREENS: ReadonlySet<string> = new Set([
	'components/marketing/cookie-prefs-drawer.tsx',
	// KNOWN EXCEPTION, to remove: the accounts import is an add screen still written by hand; the next PR moves it to the panel.
	'routes/authed/tenant/settings/_aggregator-import-drawer.tsx',
]);

const ADD_SCREEN_SIGNS =
	/from '~\/components\/ui\/(?:checkbox|switch)'|\bFieldCheckbox|\bFieldSwitch/;

test('no drawer lists checkboxes or switches of its own: adding to the view is the AddPanel', () => {
	const found = (
		readdirSync(SRC, { recursive: true, encoding: 'utf8' }) as string[]
	)
		.filter(
			(file) =>
				file.endsWith('.tsx') &&
				!file.endsWith('.test.tsx') &&
				!file.startsWith(`components${path.sep}ui${path.sep}`),
		)
		.filter((file) => {
			const source = readFileSync(path.join(SRC, file), 'utf8');
			return (
				source.includes("from '~/components/ui/drawer'") &&
				ADD_SCREEN_SIGNS.test(source)
			);
		})
		.map((file) => file.split(path.sep).join('/'))
		.filter((file) => !NOT_ADD_SCREENS.has(file));

	expect(found).toEqual([]);
});
