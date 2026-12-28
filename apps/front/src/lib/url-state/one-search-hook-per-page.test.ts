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

// The merge of address writes lives inside one `useTableSearchNavigate`; two
// of them on a page cannot see each other, so the later write puts back what
// the earlier one removed (Clear then kept the search). A page has one.
const sources = walk(join(__dirname, '../..')).filter(
	(file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file),
);

test('no file calls useTableSearchNavigate twice', () => {
	expect(
		sources.some((file) => file.endsWith('staff/invitations/index.tsx')),
	).toBe(true);
	const found = sources.filter(
		(file) =>
			(readFileSync(file, 'utf8').match(/useTableSearchNavigate\(/g) ?? [])
				.length > 1,
	);
	expect(found).toEqual([]);
});
