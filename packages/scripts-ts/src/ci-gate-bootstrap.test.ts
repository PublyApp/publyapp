import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { test } from 'vitest';
import { parse } from 'yaml';

import { repoRoot } from './repo-root.ts';

// Proves the central classifier's base-pinned ABI contract against the real
// sources. The test extracts the actual classifier step from ci.yml and runs
// it against a base-ref tree assembled from the classifier's import graph,
// never a hand-maintained file list: the base classifier imports more modules
// than the wrapper, and a missing one kills the step with
// ERR_MODULE_NOT_FOUND before it writes a single lane output.

const CLASSIFIER_PATH = 'packages/scripts-ts/src/ci-changed-paths.ts';
const WRAPPER_PATH = 'packages/scripts-ts/src/ci-classify.ts';
const ABI_MARKER = 'CI_CLASSIFIER_ABI_VERSION = 2';
const ALL_LANES_TRUE =
	'quality=true\nfront=true\napi=true\ne2e=true\ndocs=true\nreact=true\n';
// The base ref the classify job checks `base-ref` out from on a PR
// (`pull_request.base.sha` is the base branch tip; `origin/develop` is its
// local equivalent). "After this lands" is not the base: the head may drop an
// import the base classifier still needs, which the sparse list must cover.
const BASE_REF = 'origin/develop';
const centralWorkflowFile = path.join(repoRoot(), '.github/workflows/ci.yml');

// The central workflow is allowed to execute a classifier ABI that is newer
// than the exact base commit. This extracts the actual central steps so the
// compatibility behavior cannot be satisfied by a hand-written fixture.
const extractCentralStep = (id: string) => {
	const document = parse(readFileSync(centralWorkflowFile, 'utf8'));
	// @ts-expect-error rung-0: add proper type in later rung
	const step = document.jobs.classify.steps.find((s) => s.id === id);

	assert.ok(step, `central ci: expected the ${id} step`);
	return step;
};

const runInline = (
	script: string,
	cwd: string,
	env: Record<string, string> = {},
) => {
	const githubOutputPath = path.join(cwd, 'github-output.txt');
	writeFileSync(githubOutputPath, '');
	const result = execFileSync('bash', ['-e', '-c', script], {
		cwd,
		env: { ...process.env, ...env, GITHUB_OUTPUT: githubOutputPath },
		encoding: 'utf8',
	});
	return { stdout: result, output: readFileSync(githubOutputPath, 'utf8') };
};

const LOCAL_IMPORT = /(?:from\s+|import\s*)['"](\.[^'"]+)['"]/g;

const localImports = (source: string): string[] => {
	const specifiers: string[] = [];
	for (const match of source.matchAll(LOCAL_IMPORT)) {
		const specifier = match[1];
		if (specifier !== undefined) {
			specifiers.push(specifier);
		}
	}
	return [...new Set(specifiers)];
};

const readWorkingTreeModule = (relativePath: string): string =>
	readFileSync(path.join(repoRoot(), relativePath), 'utf8');

/** Reads a module exactly as the classify job's base checkout sees it. */
const readBaseModule = (relativePath: string): string => {
	try {
		return execFileSync('git', ['show', `${BASE_REF}:${relativePath}`], {
			cwd: repoRoot(),
			encoding: 'utf8',
		});
	} catch (error) {
		throw new Error(
			`the base ref ${BASE_REF} has no ${relativePath}: ${
				error instanceof Error ? error.message : String(error)
			}`,
		);
	}
};

/** Every local module reachable from `seedPaths`, in repository-relative form. */
const moduleGraph = (
	seedPaths: readonly string[],
	readModule: (relativePath: string) => string,
): string[] => {
	const pending = [...seedPaths];
	const found = new Set<string>();
	while (pending.length > 0) {
		const relativePath = pending.pop();
		if (relativePath === undefined || found.has(relativePath)) {
			continue;
		}
		found.add(relativePath);
		for (const specifier of localImports(readModule(relativePath))) {
			pending.push(
				path.posix.normalize(
					path.posix.join(path.posix.dirname(relativePath), specifier),
				),
			);
		}
	}
	return [...found];
};

/**
 * Stages the module graph into `targetRoot`, preserving the repository layout.
 * Derived from the sources themselves, so a new classifier import needs no edit
 * here.
 */
const stageModuleGraph = (
	seedPaths: readonly string[],
	readModule: (relativePath: string) => string,
	targetRoot: string,
): void => {
	for (const relativePath of moduleGraph(seedPaths, readModule)) {
		const targetPath = path.join(targetRoot, relativePath);
		mkdirSync(path.dirname(targetPath), { recursive: true });
		writeFileSync(targetPath, readModule(relativePath));
	}
};

const withFixture = (body: (cwd: string) => void) => {
	const cwd = mkdtempSync(
		path.join(os.tmpdir(), 'publyapp-ci-central-bootstrap-'),
	);
	try {
		body(cwd);
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
};

test('central ci: the base checkout lists every module the classifier imports', () => {
	const step = extractCentralStep('base_checkout');
	const sparseCheckout: string = step.with?.['sparse-checkout'];
	assert.equal(typeof sparseCheckout, 'string');
	const listed = new Set(
		sparseCheckout
			.split('\n')
			.map((entry) => entry.trim())
			.filter((entry) => entry.length > 0),
	);

	for (const { label, readModule } of [
		{ label: 'head', readModule: readWorkingTreeModule },
		{ label: 'base', readModule: readBaseModule },
	]) {
		for (const modulePath of moduleGraph([CLASSIFIER_PATH], readModule)) {
			assert.ok(
				listed.has(modulePath),
				`ci.yml base checkout must list ${modulePath}; the ${label} classifier imports it`,
			);
		}
	}
});

test('central ci: the base-pinned classifier at the current ABI writes every lane', () => {
	const script = extractCentralStep('classifier').run;
	withFixture((cwd) => {
		// After this change lands, the base checkout is these very sources, so
		// both trees come from the working tree and the fixture is deterministic.
		stageModuleGraph(
			[CLASSIFIER_PATH],
			readWorkingTreeModule,
			path.join(cwd, 'base-ref'),
		);
		stageModuleGraph([WRAPPER_PATH], readWorkingTreeModule, cwd);

		const { stdout, output } = runInline(script, cwd, {
			GITHUB_EVENT_NAME: 'push',
			GITHUB_REF: 'refs/heads/develop',
			GH_REPO: '',
		});

		// The real base classifier ran and wrote the lane set, not the fallback.
		assert.match(stdout, /"outputs"/);
		assert.doesNotMatch(stdout, /base classifier ABI is unavailable/);
		assert.equal(output, ALL_LANES_TRUE);
	});
});

test('central ci: a base classifier without the current ABI is never invoked', () => {
	const script = extractCentralStep('classifier').run;
	withFixture((cwd) => {
		// A base commit older than the ABI marker: the wrapper must fail closed
		// to every lane instead of spawning a classifier it cannot read.
		const preAbiModule = (relativePath: string): string => {
			const source = readWorkingTreeModule(relativePath);
			if (relativePath !== CLASSIFIER_PATH) {
				return source;
			}
			const withoutMarker = source.replace(`export const ${ABI_MARKER};\n`, '');
			assert.notEqual(
				withoutMarker,
				source,
				'the classifier must declare the ABI marker this test strips',
			);
			return withoutMarker;
		};
		stageModuleGraph(
			[CLASSIFIER_PATH],
			preAbiModule,
			path.join(cwd, 'base-ref'),
		);
		stageModuleGraph([WRAPPER_PATH], readWorkingTreeModule, cwd);

		const { stdout, output } = runInline(script, cwd, {
			GITHUB_EVENT_NAME: 'push',
			GITHUB_REF: 'refs/heads/develop',
			GH_REPO: '',
		});

		assert.match(stdout, /base classifier ABI is unavailable/);
		assert.doesNotMatch(stdout, /"outputs"/);
		assert.equal(output, ALL_LANES_TRUE);
	});
});
