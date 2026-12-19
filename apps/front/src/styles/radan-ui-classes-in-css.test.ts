// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { compile } from '@tailwindcss/node';
import { Scanner } from '@tailwindcss/oxide';
import { describe, expect, it } from 'vitest';

/**
 * Tailwind never reads node_modules, so a radan-ui component whose file our
 * `app.css` does not `@source` renders without its classes (the active tab had
 * no underline). Compile `app.css` as the build does, once with what Tailwind
 * scans today and once with every class radan-ui ships on the web: any rule
 * only the second one produces is a class the app silently lacks.
 */
const cssPath = path.resolve(process.cwd(), 'src/styles/app.css');
const libDir = path.resolve(
	process.cwd(),
	'node_modules/@radandevist/radan-ui/dist/web',
);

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
		const libCandidates = new Scanner({
			sources: [{ base: libDir, pattern: '**/*.js', negated: false }],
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
