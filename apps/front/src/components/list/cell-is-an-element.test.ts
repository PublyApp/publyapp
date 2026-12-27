/**
 * @vitest-environment node
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test } from 'vitest';

const walk = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
		entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
	);

// `cell: Dash` makes the list call the component as a plain function: the
// React Compiler gives it a slot in ListPage's own memo cache for every row,
// and the page breaks when the row count changes (5 rows then 30). A cell is
// written `cell: () => <Dash />`.
const sources = walk(join(__dirname, '../..')).filter(
	(file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file),
);

test('no column passes a component as its cell', () => {
	// The walk must reach the file that had the bug, or it checks nothing.
	expect(
		sources.some((file) => file.endsWith('_staff-users-list-config.tsx')),
	).toBe(true);
	const found = sources.filter((file) =>
		/\bcell:\s*[A-Z]\w*\s*[,}]/.test(readFileSync(file, 'utf8')),
	);
	expect(found).toEqual([]);
});
