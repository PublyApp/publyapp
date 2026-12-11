import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { isDirectRun } from './is-direct-run.ts';
import { repoRoot } from './repo-root.ts';

// Proof that the prebuilt API `Test` output a CI shard downloaded is the one built
// from the commit the shard is running (#2710). The build job writes the stamp next
// to the output it uploads; every shard verifies it before it lists or runs a test,
// and fails closed: a missing stamp, a missing test assembly or another commit stops
// the shard instead of running tests against a stale build.
//
//   node packages/scripts-ts/src/ci-api-build-stamp.ts write   (build job)
//   node packages/scripts-ts/src/ci-api-build-stamp.ts verify  (each shard)

/** Where the artifact is unpacked, relative to the repository root. */
export const API_BUILD_DIRECTORY = 'apps/api/.artifacts';
export const STAMP_FILE = 'ci-api-build.json';
// The target framework is part of the path: a .NET version bump must update it
// (and shows up in the version-migration grep for `net11.0`); until then the
// shards fail closed on a missing assembly.
export const TEST_ASSEMBLY =
	'bin/PublyApp.Api.Tests/Test/net11.0/PublyApp.Api.Tests.dll';

export const stampContent = (commit: string): string =>
	`${JSON.stringify({ commit })}\n`;

/** The failure reason, or `null` when the stamp proves a build of `commit`. */
export const stampProblem = (
	content: string | undefined,
	commit: string | undefined,
	assemblyExists: boolean,
): string | null => {
	if (commit === undefined || commit === '') {
		return 'GITHUB_SHA is not set, so the prebuilt API output cannot be tied to a commit';
	}
	if (content === undefined) {
		return `the prebuilt API output has no ${STAMP_FILE}; the build artifact is missing`;
	}
	let built: unknown;
	try {
		built = (JSON.parse(content) as { commit?: unknown }).commit;
	} catch {
		return `${STAMP_FILE} is not valid JSON`;
	}
	if (built !== commit) {
		return `the prebuilt API output was built from ${String(built)}, this run is ${commit}`;
	}
	if (!assemblyExists) {
		return `the prebuilt API output has no ${TEST_ASSEMBLY}`;
	}
	return null;
};

const stampPath = (root: string): string =>
	path.join(root, API_BUILD_DIRECTORY, STAMP_FILE);

const assemblyExists = (root: string): boolean =>
	existsSync(path.join(root, API_BUILD_DIRECTORY, TEST_ASSEMBLY));

/** Throws when the downloaded output is not a build of `commit`. */
export const verifyApiBuild = (
	commit: string | undefined = process.env['GITHUB_SHA'],
	root: string = repoRoot(),
): void => {
	const file = stampPath(root);
	const problem = stampProblem(
		existsSync(file) ? readFileSync(file, 'utf8') : undefined,
		commit,
		assemblyExists(root),
	);
	if (problem !== null) {
		throw new Error(`::error::${problem}`);
	}
};

if (isDirectRun(import.meta.url)) {
	try {
		if (process.argv[2] === 'write') {
			const commit = process.env['GITHUB_SHA'] ?? '';
			if (commit === '') {
				throw new Error('GITHUB_SHA is not set');
			}
			// A failed build leaves no assembly: never stamp it.
			if (!assemblyExists(repoRoot())) {
				throw new Error(`no ${TEST_ASSEMBLY}; the API test build failed`);
			}
			writeFileSync(stampPath(repoRoot()), stampContent(commit));
		} else if (process.argv[2] === 'verify') {
			verifyApiBuild();
		} else {
			throw new Error('usage: ci-api-build-stamp.ts write|verify');
		}
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		process.exit(1);
	}
}
