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

// Any quoted spelling: `from '…'`, bare `import '…'`, `import('…')`.
const entryPattern = /['"]@radandevist\/radan-ui\/([\w-]+)['"]/g;
const chunkPattern = /['"](\.{1,2}\/[^'"]+\.js)['"]/g;

const entriesIn = (source: string): string[] =>
	[...source.matchAll(entryPattern)].map((match) => match[1]);
const chunksIn = (source: string): string[] =>
	[...source.matchAll(chunkPattern)].map((match) => match[1]);

const importedEntries = (): string[] => {
	const names = new Set<string>();
	for (const file of readdirSync(path.resolve(process.cwd(), 'src'), {
		recursive: true,
	})) {
		// this file spells imports as test data
		if (
			!/\.tsx?$/.test(String(file)) ||
			String(file).endsWith('classes-in-css.test.ts')
		) {
			continue;
		}
		const source = readFileSync(
			path.resolve(process.cwd(), 'src', String(file)),
			'utf8',
		);
		for (const name of entriesIn(source)) {
			names.add(name);
		}
	}
	return [...names];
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
		for (const chunk of chunksIn(readFileSync(file, 'utf8'))) {
			todo.push(path.resolve(path.dirname(file), chunk));
		}
	}
	// the `cn` chunk holds tailwind-merge group names, not classes
	return [...seen].filter((file) => !/[\\/]cn-[^\\/]*$/.test(file));
};

const rules = (css: string): Set<string> =>
	new Set(css.split('\n').map((line) => line.trim()));

describe('radan-ui import spellings', () => {
	it.each([
		["import { Tabs } from '@radandevist/radan-ui/tabs';"],
		["import '@radandevist/radan-ui/tabs';"],
		["const T = lazy(() => import('@radandevist/radan-ui/tabs'));"],
		['export { Tabs } from "@radandevist/radan-ui/tabs";'],
	])('finds the entry in %s', (source) => {
		expect(entriesIn(source)).toEqual(['tabs']);
	});

	it.each([
		['export { t } from "./_chunks/a.js";'],
		['import { t } from "../a.js";'],
		['import "./a.js";'],
		['const a = import("./a.js");'],
	])('finds the chunk in %s', (source) => {
		expect(chunksIn(source)).toHaveLength(1);
	});
});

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
