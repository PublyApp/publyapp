import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';

import {
	COMPOSE_FILE,
	IMAGE_BUILDS,
	NotKeyable,
	type TreeListing,
	buildInputs,
	ignoreMatcher,
	inputsKey,
	parseDockerfile,
} from './ci-e2e-image-inputs.ts';
import {
	execRun,
	localBlobReader,
	localTreeSource,
} from './ci-e2e-image-trust.ts';

const PIN = `node:24-alpine@sha256:${'a'.repeat(64)}`;
const build = { service: 's', context: '.', dockerfile: 'Dockerfile' };
const listingOf = (files: Record<string, string>): TreeListing =>
	new Map(
		Object.entries(files).map(([path, sha]) => [path, { mode: '100644', sha }]),
	);
const contents = (files: Record<string, string>) => (path: string) =>
	files[path];

describe('Dockerfile parsing', () => {
	test('collects COPY sources, skips --from copies and joins continuations', () => {
		const facts = parseDockerfile(
			`FROM ${PIN} AS a\nCOPY a.txt \\\n  b.txt ./\nFROM ${PIN}\nCOPY --from=a /x /y\nCOPY ["c d", "./"]\n`,
		);
		expect(facts.sources).toEqual(['a.txt', 'b.txt', 'c d']);
	});

	test.each([
		['an unpinned base', 'FROM node:24-alpine\n'],
		['a variable base', 'ARG B\nFROM $B\n'],
		['a remote ADD', `FROM ${PIN}\nADD https://x.example/a.tgz /a\n`],
		['a bind mount', `FROM ${PIN}\nRUN --mount=type=bind,target=/m ls\n`],
		['a heredoc COPY', `FROM ${PIN}\nCOPY <<EOF /a\nx\nEOF\n`],
	])('refuses to key %s', (_name, text) => {
		expect(() => parseDockerfile(text)).toThrow(NotKeyable);
	});

	test('a later stage may start FROM an earlier one', () => {
		expect(() =>
			parseDockerfile(`FROM ${PIN} AS base\nFROM base\n`),
		).not.toThrow();
	});
});

describe('.dockerignore matching', () => {
	const ignored = ignoreMatcher(
		'node_modules\n**/dist\n**/*.test.*\n/.git\ntmp/\n',
	);

	test('matches root names, anywhere-names, globs and children of ignored dirs', () => {
		expect(ignored('node_modules/x/y.js')).toBe(true);
		expect(ignored('a/b/dist/c.js')).toBe(true);
		expect(ignored('a/b/c.test.ts')).toBe(true);
		expect(ignored('.git/HEAD')).toBe(true);
		expect(ignored('tmp/x')).toBe(true);
	});

	test('does not over-match', () => {
		expect(ignored('a/node_modules/x')).toBe(false);
		expect(ignored('src/index.ts')).toBe(false);
		expect(ignored('distant/x')).toBe(false);
	});

	test('refuses exceptions and classes it cannot match', () => {
		expect(() => ignoreMatcher('!keep')).toThrow(NotKeyable);
		expect(() => ignoreMatcher('[ab]')).toThrow(NotKeyable);
	});
});

describe('input key', () => {
	const dockerfile = `FROM ${PIN}\nCOPY app ./app\nCOPY lock.yml ./\n`;
	const base = {
		Dockerfile: 'd1',
		[COMPOSE_FILE]: 'c1',
		'app/a.ts': 'a1',
		'app/b.ts': 'b1',
		'lock.yml': 'l1',
		'docs/readme.md': 'r1',
	};
	const key = (files: Record<string, string>, text = dockerfile) =>
		inputsKey(
			build,
			listingOf(files),
			contents({ ...files, Dockerfile: text }),
		);

	test('ignores files the Dockerfile never copies', () => {
		expect(key({ ...base, 'docs/readme.md': 'changed' })).toBe(key(base));
	});

	test.each([
		['a copied file', { 'app/a.ts': 'changed' }],
		['the lockfile', { 'lock.yml': 'changed' }],
		['the Dockerfile', { Dockerfile: 'changed' }],
		['the compose build args', { [COMPOSE_FILE]: 'changed' }],
		['a new file in a copied directory', { 'app/new.ts': 'n1' }],
	])('changes when %s changes', (_name, change) => {
		expect(key({ ...base, ...change })).not.toBe(key(base));
	});

	test('a COPY line added to the Dockerfile widens the input set', () => {
		const wider = `${dockerfile}COPY docs ./docs\n`;
		expect(
			buildInputs(
				build,
				listingOf(base),
				contents({ ...base, Dockerfile: wider }),
			),
		).toContain('docs/readme.md');
		expect(key(base, wider)).not.toBe(key(base));
	});

	test('a COPY that matches nothing is not keyable', () => {
		expect(() => key(base, `${dockerfile}COPY missing ./\n`)).toThrow(
			NotKeyable,
		);
	});

	test('the ignore file removes files from the set', () => {
		const files = { ...base, '.dockerignore': 'i1', 'app/a.test.ts': 't1' };
		const read = contents({
			...files,
			Dockerfile: dockerfile,
			'.dockerignore': '**/*.test.*\n',
		});
		const inputs = buildInputs(build, listingOf(files), read);
		expect(inputs).not.toContain('app/a.test.ts');
		expect(inputs).toContain('.dockerignore');
	});
});

describe('the real images', () => {
	const listing = localTreeSource(execRun)('HEAD') as TreeListing;
	const read = localBlobReader(listing, execRun);

	test('the build table mirrors the compose file', () => {
		const compose = parse(
			readFileSync(
				resolve(import.meta.dirname, '../../..', COMPOSE_FILE),
				'utf8',
			),
		) as {
			services: Record<
				string,
				{ build?: { context: string; dockerfile: string } }
			>;
		};
		const composeDir = 'apps/front';
		for (const entry of IMAGE_BUILDS) {
			const declared = compose.services[entry.service]?.build;
			expect(declared, entry.service).toBeDefined();
			expect(posixJoin(composeDir, declared?.context ?? '')).toBe(
				entry.context,
			);
			const file = declared?.dockerfile ?? 'Dockerfile';
			expect(
				posixJoin(posixJoin(composeDir, declared?.context ?? ''), file),
			).toBe(entry.dockerfile);
		}
		const withBuild = Object.entries(compose.services)
			.filter(([, service]) => service.build !== undefined)
			.map(([name]) => name)
			.sort();
		expect(withBuild).toEqual(
			IMAGE_BUILDS.map((entry) => entry.service).sort(),
		);
	});

	test.each(IMAGE_BUILDS.map((entry) => [entry.service, entry] as const))(
		'%s: every COPY the Dockerfile makes is inside the derived inputs',
		(_service, entry) => {
			const inputs = new Set(buildInputs(entry, listing, read));
			const sources = parseDockerfile(read(entry.dockerfile) ?? '').sources;
			expect(sources.length).toBeGreaterThan(0);
			for (const source of sources.filter(
				(item) => item !== '.' && !/[*?]/.test(item),
			)) {
				const target = posixJoin(entry.context, source);
				const covered = [...inputs].some(
					(path) => path === target || path.startsWith(`${target}/`),
				);
				const ignoredOnPurpose = ignoreMatcher(read('.dockerignore') ?? '')(
					source,
				);
				expect(
					covered || ignoredOnPurpose,
					`${entry.service} misses ${target}`,
				).toBe(true);
			}
			expect(inputs.has(entry.dockerfile)).toBe(true);
			expect(inputs.has(COMPOSE_FILE)).toBe(true);
		},
	);

	test('api inputs carry the project files and lockfiles its COPY lines name', () => {
		const inputs = buildInputs(
			IMAGE_BUILDS[1] as (typeof IMAGE_BUILDS)[number],
			listing,
			read,
		);
		for (const path of [
			'global.json',
			'Directory.Packages.props',
			'apps/api/PublyApp.Api.csproj',
		]) {
			expect(inputs).toContain(path);
		}
	});

	test('front keys the whole context, so the lockfile and any source are inside it', () => {
		const inputs = buildInputs(
			IMAGE_BUILDS[3] as (typeof IMAGE_BUILDS)[number],
			listing,
			read,
		);
		expect(inputs).toContain('pnpm-lock.yaml');
		expect(inputs.some((path) => path.startsWith('apps/front/src/'))).toBe(
			true,
		);
		expect(inputs.some((path) => path.endsWith('.test.ts'))).toBe(false);
	});
});

const posixJoin = (left: string, right: string): string =>
	resolve('/', left, right).slice(1) || '.';
