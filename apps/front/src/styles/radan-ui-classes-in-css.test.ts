// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { compile } from '@tailwindcss/node';
import { Scanner } from '@tailwindcss/oxide';
import { describe, expect, it } from 'vitest';

/**
 * Tailwind never reads node_modules, so a radan-ui component whose file our
 * `app.css` does not `@source` renders without its classes (the active tab had
 * no underline). Compile `app.css` as the build does, once with what Tailwind
 * scans today and once with every class of the radan-ui components WE IMPORT
 * (their entry file and the chunks it loads, found from the import
 * statements): any rule only the second one produces is a class the app
 * silently lacks. Components we do not import are left out on purpose, so
 * their layers (z-index...) do not enter the app before we adopt them.
 */
const cssPath = path.resolve(process.cwd(), 'src/styles/app.css');
const libDir = path.resolve(
	process.cwd(),
	'node_modules/@radandevist/radan-ui/dist/web',
);

const entryPattern = /from '@radandevist\/radan-ui\/([\w-]+)'/g;
const chunkPattern = /from "(\.\/[^"]+)"/g;

const importedEntries = (): string[] => {
	const names = new Set<string>();
	for (const file of readdirSync(path.resolve(process.cwd(), 'src'), {
		recursive: true,
	})) {
		if (!/\.tsx?$/.test(String(file))) {
			continue;
		}
		const source = readFileSync(
			path.resolve(process.cwd(), 'src', String(file)),
			'utf8',
		);
		for (const match of source.matchAll(entryPattern)) {
			names.add(match[1]);
		}
	}
	return [...names].filter((name) => !name.endsWith('.css'));
};

/** Each entry file plus every chunk it loads, transitively. */
const loadedFiles = (entries: string[]): string[] => {
	const seen = new Set<string>();
	const todo = entries.map((name) => path.join(libDir, `${name}.js`));
	for (let file = todo.pop(); file; file = todo.pop()) {
		if (seen.has(file)) {
			continue;
		}
		seen.add(file);
		for (const match of readFileSync(file, 'utf8').matchAll(chunkPattern)) {
			todo.push(path.resolve(path.dirname(file), match[1]));
		}
	}
	// the `cn` chunk lists tailwind-merge group names (`accent-foreground`...), not classes
	return [...seen].filter((file) => !/[\\/]cn-[^\\/]*$/.test(file));
};

const rules = (css: string): Set<string> =>
	new Set(css.split('\n').map((line) => line.trim()));

describe('radan-ui web classes in the compiled app CSS', () => {
	it('lacks no class a radan-ui component uses', async () => {
		const compiler = await compile(readFileSync(cssPath, 'utf8'), {
			base: path.dirname(cssPath),
			onDependency: () => undefined,
		});
		const root = compiler.root === 'none' ? null : compiler.root;
		const appSources = [
			...(root ? [{ ...root, negated: false }] : []),
			...compiler.sources,
		];
		const appCandidates = new Scanner({ sources: appSources }).scan();
		const files = loadedFiles(importedEntries());
		expect(files.length).toBeGreaterThan(0);
		const libCandidates = new Scanner({
			sources: files.map((file) => ({
				base: path.dirname(file),
				pattern: path.basename(file),
				negated: false,
			})),
		}).scan();
		expect(libCandidates.length).toBeGreaterThan(0);
		const withApp = rules(compiler.build(appCandidates));
		const withLib = compiler.build(libCandidates);
		const missing = [...rules(withLib)].filter(
			(line) => line.startsWith('.') && !withApp.has(line),
		);
		expect(missing).toEqual([]);
	});
});
