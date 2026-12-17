import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, test } from 'vitest';

import {
	classifyPath,
	isSizeExempt,
	loadConfig,
	QUALITY_CLI,
} from './conventions-quality.ts';
import { repoRoot } from './repo-root.ts';
import { commitFixture, gitFixture } from './test-support/git-fixture.ts';

// Contract tests for the two `conventions` commands this repo adopted (#2614).
// They drive the REAL CLI on throwaway git fixtures, so a future package bump
// that stops rejecting one of these violations fails here instead of printing
// a green gate. The package ships no tests in its tarball; this is the repo's
// red/green proof that the wiring still bites.
//
// The measurement binary is Linux x64 only (docs/guides/quality-ratchet.md):
// the quality cases skip elsewhere, and Linux CI is authoritative.

const CLI = QUALITY_CLI;
const REPO = repoRoot();
const measurementAvailable =
	process.platform === 'linux' && process.arch === 'x64';

// Two identical files produce the valid clone `assertSnapshot` requires; a
// single tiny file would be refused as an empty scan before any check runs.
const DUPLICATED_SOURCE = `export function evenTotal(values: number[]): number {
	let total = 0;
	for (const value of values) {
		if (value > 0 && value % 2 === 0) {
			total += value;
		}
	}
	return total;
}

export function positiveTotal(values: number[]): number {
	let total = 0;
	for (const value of values) {
		if (value > 0) {
			total += value;
		}
	}
	return total;
}
`;

type Thresholds = {
	complexityPer1k: number;
	duplicationPer1k: number;
	functionCap: number;
	prSizeMaxLines: number;
	ownerApproved: string[];
};

const config = (thresholds: Partial<Thresholds>): string =>
	JSON.stringify({
		zones: [
			{
				name: 'app',
				include: ['src/**'],
				baseline: {
					complexityPer1k: thresholds.complexityPer1k ?? 10_000,
					duplicationPer1k: thresholds.duplicationPer1k ?? 10_000,
				},
			},
		],
		tolerancePer1k: 0,
		functionCap: thresholds.functionCap ?? 10_000,
		prSizeMaxLines: thresholds.prSizeMaxLines ?? 10_000,
		ownerApproved: thresholds.ownerApproved ?? [],
	});

interface Result {
	status: number | null;
	stdout: string;
	stderr: string;
}

/** Builds a two-commit base→head PR and runs a command in it, then cleans up. */
const runOnFixture = (
	command: 'quality' | 'catalog',
	mutate: (root: string) => void,
	options: {
		baseSource?: string;
		config?: Partial<Thresholds>;
		event?: 'merge_group' | 'pull_request';
		labels?: string[];
		withSource?: boolean;
	} = {},
): Result => {
	const root = fs.mkdtempSync(
		path.join(os.tmpdir(), `conventions-${command}-`),
	);
	const eventName = options.event ?? 'pull_request';
	try {
		gitFixture(root, ['init', '-q']);
		if (options.withSource !== false) {
			fs.mkdirSync(path.join(root, 'src'));
			fs.writeFileSync(
				path.join(root, 'quality.config.json'),
				config(options.config ?? {}),
			);
			const source = options.baseSource ?? DUPLICATED_SOURCE;
			fs.writeFileSync(path.join(root, 'src/a.ts'), source);
			fs.writeFileSync(path.join(root, 'src/b.ts'), source);
		}
		const base = commitFixture(root, 'base');
		mutate(root);
		const head = commitFixture(root, 'head');
		const event = path.join(root, 'event.json');
		fs.writeFileSync(
			event,
			JSON.stringify(
				eventName === 'merge_group'
					? { merge_group: { base_sha: base } }
					: {
							pull_request: {
								base: { sha: base },
								head: { sha: head },
								labels: (options.labels ?? []).map((name) => ({ name })),
							},
						},
			),
		);
		const env: NodeJS.ProcessEnv = {
			...process.env,
			GITHUB_EVENT_NAME: eventName,
			GITHUB_EVENT_PATH: event,
		};
		delete env.QUALITY_BASE;
		delete env.QUALITY_SIZE_EXCEPTION;
		const result = spawnSync(process.execPath, [CLI, command], {
			cwd: root,
			encoding: 'utf8',
			env,
			timeout: 60_000,
		});
		return {
			status: result.status,
			stdout: result.stdout,
			stderr: result.stderr,
		};
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
};

/** A function whose cognitive complexity is one per top-level `if`. */
const cappedSource = (conditions: number): string =>
	`export function capped(value: number): number {\n\tlet total = 0;\n${Array.from(
		{ length: conditions },
		(_, index) => `\tif (value > ${index}) {\n\t\ttotal += 1;\n\t}\n`,
	).join('')}\treturn total;\n}\n`;

/** Two workspaces share `left-pad`, either through the catalog or pinned inline. */
const writeCatalogWorkspace = (root: string, catalogued: boolean): void => {
	for (const name of ['one', 'two']) {
		fs.mkdirSync(path.join(root, `packages/${name}`), { recursive: true });
		fs.writeFileSync(
			path.join(root, `packages/${name}/package.json`),
			JSON.stringify({
				name,
				dependencies: {
					'left-pad': catalogued ? 'catalog:' : '^1.0.0',
				},
			}),
		);
	}
	fs.writeFileSync(
		path.join(root, 'pnpm-workspace.yaml'),
		catalogued
			? 'packages:\n  - packages/*\ncatalog:\n  left-pad: 1.0.0\n'
			: 'packages:\n  - packages/*\n',
	);
	fs.writeFileSync(
		path.join(root, 'package.json'),
		JSON.stringify({ name: 'fixture', private: true }),
	);
};

describe.skipIf(!measurementAvailable)(
	'quality gate measured against a fixture repo',
	{ timeout: 70_000 },
	() => {
		test('quality rejects a PR over the configured size cap', () => {
			const result = runOnFixture(
				'quality',
				(root) => {
					fs.writeFileSync(
						path.join(root, 'notes.md'),
						Array.from({ length: 10 }, (_, index) => `line ${index}`).join(
							'\n',
						) + '\n',
					);
				},
				{ config: { prSizeMaxLines: 5 } },
			);
			assert.equal(result.status, 1, result.stderr);
			assert.match(result.stderr, /SIZE 10 added lines .* > 5\./);
		});

		test('quality rejects a zone metric above its baseline', () => {
			const result = runOnFixture('quality', () => {}, {
				config: { complexityPer1k: 0 },
			});
			assert.equal(result.status, 1, result.stderr);
			assert.match(
				result.stderr,
				/RATCHET app\.complexityPer1k: .* > baseline 0 /,
			);
		});

		test('quality rejects a new function above the cap', () => {
			const result = runOnFixture(
				'quality',
				(root) => {
					fs.writeFileSync(
						path.join(root, 'src/c.ts'),
						`export function delta(value: number): number {\n\tif (value > 10) {\n\t\treturn 1;\n\t}\n\tif (value > 20) {\n\t\treturn 2;\n\t}\n\tif (value > 30) {\n\t\treturn 3;\n\t}\n\treturn 0;\n}\n`,
					);
				},
				{ config: { functionCap: 1 } },
			);
			assert.equal(result.status, 1, result.stderr);
			assert.match(
				result.stderr,
				/FUNCTION src\/c\.ts:\d+ delta: cognitive complexity 3 > 1\./,
			);
		});

		test('quality accepts a touched above-cap function that strictly decreases', () => {
			const result = runOnFixture(
				'quality',
				(root) => {
					fs.writeFileSync(path.join(root, 'src/a.ts'), cappedSource(16));
					fs.writeFileSync(path.join(root, 'src/b.ts'), cappedSource(16));
				},
				{ baseSource: cappedSource(17), config: { functionCap: 15 } },
			);
			assert.equal(result.status, 0, result.stderr);
		});

		test('quality rejects a touched above-cap function that does not go down', () => {
			const result = runOnFixture(
				'quality',
				(root) => {
					const source = cappedSource(17).replace('value > 3', 'value > 4');
					fs.writeFileSync(path.join(root, 'src/a.ts'), source);
					fs.writeFileSync(path.join(root, 'src/b.ts'), source);
				},
				{ baseSource: cappedSource(17), config: { functionCap: 15 } },
			);
			assert.equal(result.status, 1, result.stderr);
			assert.match(
				result.stderr,
				/FUNCTION src\/a\.ts:1 capped: cognitive complexity 17 \(was 17\) > 15\. A function above the cap must go down/,
			);
		});

		test('quality accepts a PR under every threshold', () => {
			const result = runOnFixture('quality', (root) => {
				fs.writeFileSync(path.join(root, 'notes.md'), 'one\ntwo\nthree\n');
			});
			assert.equal(result.status, 0, result.stderr);
			assert.match(result.stdout, /"app":\{"complexityPer1k":/);
		});

		test('quality rejects a raised baseline without the owner label', () => {
			const result = runOnFixture(
				'quality',
				(root) => {
					fs.writeFileSync(
						path.join(root, 'quality.config.json'),
						config({ prSizeMaxLines: 10 }),
					);
				},
				{ config: { prSizeMaxLines: 5 } },
			);
			assert.equal(result.status, 1, result.stderr);
			assert.match(result.stderr, /BASELINE raised \(prSizeMaxLines 5 -> 10\)/);
		});

		test('quality accepts a raised baseline with the owner label', () => {
			const result = runOnFixture(
				'quality',
				(root) => {
					fs.writeFileSync(
						path.join(root, 'quality.config.json'),
						config({ prSizeMaxLines: 10 }),
					);
				},
				{
					config: { prSizeMaxLines: 5 },
					labels: ['quality-baseline-exception'],
				},
			);
			assert.equal(result.status, 0, result.stderr);
		});

		test('quality accepts a raise approved in ownerApproved (merge queue)', () => {
			const result = runOnFixture(
				'quality',
				(root) => {
					fs.writeFileSync(
						path.join(root, 'quality.config.json'),
						config({
							ownerApproved: ['prSizeMaxLines=10'],
							prSizeMaxLines: 10,
						}),
					);
				},
				{ config: { prSizeMaxLines: 5 }, event: 'merge_group' },
			);
			assert.equal(result.status, 0, result.stderr);
		});

		test('quality rejects a raise re-authorised by a base ownerApproved entry', () => {
			const result = runOnFixture(
				'quality',
				(root) => {
					fs.writeFileSync(
						path.join(root, 'quality.config.json'),
						config({
							ownerApproved: ['prSizeMaxLines=10'],
							prSizeMaxLines: 10,
						}),
					);
				},
				{
					config: {
						ownerApproved: ['prSizeMaxLines=10'],
						prSizeMaxLines: 5,
					},
					event: 'merge_group',
				},
			);
			assert.equal(result.status, 1, result.stderr);
			assert.match(result.stderr, /BASELINE raised \(prSizeMaxLines 5 -> 10\)/);
		});
	},
);

test('catalog rejects a dependency pinned outside the catalog', () => {
	const result = runOnFixture(
		'catalog',
		(root) => writeCatalogWorkspace(root, false),
		{ withSource: false },
	);
	assert.equal(result.status, 1, result.stderr);
	assert.match(
		result.stderr,
		/CATALOG left-pad: shared \(\^1\.0\.0, \^1\.0\.0\), use "catalog:"/,
	);
});

test('catalog accepts a shared dependency declared through the catalog', () => {
	const result = runOnFixture(
		'catalog',
		(root) => writeCatalogWorkspace(root, true),
		{ withSource: false },
	);
	assert.equal(result.status, 0, result.stderr);
	assert.match(result.stdout, /catalog OK: 3 manifests/);
});

test('quality.config.json classifies every documented subtree', () => {
	const quality = loadConfig(REPO, 'quality.config.json');
	// One row per include glob and for every exclusion the gate relies on. A
	// dropped include glob or a new `exclude` entry turns its row null, and no
	// metric test can see it: the PR itself is still measured with the base
	// config, and from the next PR on the subtree is silently unjudged.
	// Tooling wins over tests, tests over api/front, through `priority`.
	const cases = {
		// tooling, including its precedence over matching test files
		'packages/scripts-ts/src/verify-local.ts': 'tooling',
		'packages/scripts-ts/src/verify-local.test.ts': 'tooling',
		'packages/scripts-cs/Commands/GenerateTranslationKeys.cs': 'tooling',
		'packages/lint-cs/CoalesceThrowAnalyzer.Spec.cs': 'tooling',
		'apps/front/scripts/ci/__fixtures__/corrupt-fixture.test.ts': 'tooling',
		'apps/front/tools/ci/node-24-type-stripping-lib.ts': 'tooling',
		// tests-api
		'apps/api/Data/DbContext/AppDbContextTenantFilter.Spec.cs': 'tests-api',
		'apps/api/Lib/Testing/Diagnostics/ProcessRunner.cs': 'tests-api',
		'apps/api/Tests/AssemblyInfo.cs': 'tests-api',
		// tests-front, including both brace-glob and __tests__ coverage
		'apps/front/src/components/ui/avatar.test.tsx': 'tests-front',
		'apps/front/src/__tests__/h.ts': 'tests-front',
		'packages/shared-ts/src/lib/logger/__tests__/fixtures/sigterm-child.ts':
			'tests-front',
		'packages/shared-ts/src/x.test.ts': 'tests-front',
		'apps/front/e2e/__tests__/describe-shapes.test.ts': 'tests-front',
		'apps/front/tests/fixtures/route-loader-guard/lib/query/fake-staff-roles.ts':
			'tests-front',
		// sources
		'apps/api/Program.cs': 'api',
		'apps/front/src/components/ui/avatar.tsx': 'front',
		'packages/shared-ts/src/lib/analytics/adapters/memory-analytics-adapter.ts':
			'front',
		// excluded, not code, or outside every zone
		'apps/api/Migrations/M.cs': null,
		'apps/front/src/routeTree.gen.ts': null,
		'apps/api/Data/X.g.cs': null,
		'packages/client-ts/src/apiClient.ts': null,
		'apps/mobile/src/a.ts': null,
		'apps/front/deploy/a.test.ts': null,
		'README.md': null,
	} satisfies Record<string, string | null>;
	assert.deepEqual(
		[...new Set(Object.values(cases).filter((zone) => zone !== null))].sort(),
		quality.zones.map((zone) => zone.name).sort(),
	);
	for (const [file, zone] of Object.entries(cases)) {
		assert.equal(classifyPath(file, quality)?.name ?? null, zone, file);
	}
});

test('every zone include glob matches at least one tracked path', () => {
	const quality = loadConfig(REPO, 'quality.config.json');
	const tracked = gitFixture(REPO, ['ls-files']).trim().split('\n');
	for (const zone of quality.zones) {
		for (const glob of zone.include) {
			assert.ok(
				tracked.some((file) => path.matchesGlob(file, glob)),
				`zone ${zone.name} include ${glob} matches no tracked path`,
			);
		}
	}
});

test('non-code *.test.yml files stay in the PR size budget', () => {
	const quality = loadConfig(REPO, 'quality.config.json');
	for (const file of [
		'apps/front/docker-compose.test.yml',
		'apps/front/traefik-dynamic.test.yml',
	]) {
		assert.equal(isSizeExempt(file, quality), false, `${file} must count`);
	}
	assert.equal(
		isSizeExempt('apps/front/src/components/ui/avatar.test.tsx', quality),
		true,
	);
});
