import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';

import { resolveApiModules } from './api-test-selection.ts';
import { verifyApiBuild } from './ci-api-build-stamp.ts';
import { isDirectRun } from './is-direct-run.ts';
import { repoRoot } from './repo-root.ts';

// Runs one CI shard of the API integration suite (#1947) and proves it executed
// exactly the tests it was assigned.
//
// On `pull_request` it narrows the shard to the modules the diff touches (see
// api-test-selection.ts); `merge_group`, pushes and local runs get no module
// list and execute the whole suite, exactly as before.
//
//   node packages/scripts-ts/src/test-api-shard.ts <shard> <total>
//
// With `API_TEST_PREBUILT=1` (the CI shards) the output built once by the `api-build`
// job is downloaded instead of compiled: the stamp is verified, the suite is
// listed with `--no-build`, and a missing or foreign build fails the shard.
//
// Formerly the shebang body of `just test-api-shard`: `just` recipes are shell
// glue only (docs/guides/languages.md), and this one extracted a plan with two
// `sed` invocations, teed the run to a temp file, scraped the executed total
// back out and compared it. Same commands, same order, same output, same exit
// codes — now checkable without a 20-minute dotnet run.

const testProject = 'Tests/PublyApp.Api.Tests.csproj';
const apiDirectory = path.join(repoRoot(), 'apps/api');

export type ShardPlan = { assigned: number; filter: string };

/** Parses the two `tests=` / `filter=` lines `shard-api-tests.ts` prints. */
export const parseShardPlan = (output: string): ShardPlan => {
	const assigned = /^tests=(.*)$/m.exec(output)?.[1];
	const filter = /^filter=(.*)$/m.exec(output)?.[1];

	if (assigned === undefined || filter === undefined) {
		throw new Error(
			`shard plan is missing its tests=/filter= lines:\n${output}`,
		);
	}

	return { assigned: Number(assigned), filter };
};

/**
 * Reads the executed test count from `dotnet test` output. `Total tests: N` is
 * the summary line; the LAST match wins because a failed run can print more
 * than one summary. `null` when no summary was printed at all (a build error).
 */
export const findExecutedTotal = (output: string): number | null => {
	const matches = [...output.matchAll(/^ *Total tests: +([0-9]+).*/gm)];
	const last = matches.at(-1)?.[1];

	return last === undefined ? null : Number(last);
};

/** The `::error::` annotation the workflow surfaces, or null when the shard matched. */
export const mismatchMessage = (
	assigned: number,
	executed: number | null,
	shard: number,
	total: number,
): string | null =>
	executed === assigned
		? null
		: `::error::API shard ${shard}/${total} executed ${executed ?? 'no'} tests but was assigned ${assigned}`;

const fail = (message: string): never => {
	console.error(message);
	process.exit(1);
};

/** Runs a command, streaming its output to this process while keeping a copy. */
const teeCommand = (command: string, args: string[], cwd: string) =>
	new Promise<{ code: number; output: string }>((resolve, reject) => {
		const child = spawn(command, args, {
			cwd,
			// `findExecutedTotal` parses the English summary line.
			env: { ...process.env, DOTNET_CLI_UI_LANGUAGE: 'en' },
			stdio: ['inherit', 'pipe', 'pipe'],
		});
		let output = '';

		for (const stream of [child.stdout, child.stderr]) {
			stream.on('data', (chunk: Buffer) => {
				output += chunk.toString();
				process.stdout.write(chunk);
			});
		}

		child.on('error', reject);
		child.on('close', (code) => {
			resolve({ code: code ?? 1, output });
		});
	});

const run = async () => {
	const shard = Number(process.argv[2]);
	const total = Number(process.argv[3]);

	if (
		!Number.isInteger(shard) ||
		!Number.isInteger(total) ||
		shard < 1 ||
		shard > total
	) {
		fail('usage: test-api-shard.ts <shard> <total>  (1 <= shard <= total)');
	}

	// CI (#2710): the `Test` output comes from the build job. Prove it is this
	// commit's before anything lists or runs a test; locally the shard builds.
	if (process.env['API_TEST_PREBUILT'] === '1') {
		try {
			verifyApiBuild();
		} catch (error) {
			fail(error instanceof Error ? error.message : String(error));
		}
	}

	const restore = spawnSync(
		'dotnet',
		['restore', path.join(apiDirectory, testProject)],
		{ cwd: repoRoot(), stdio: 'inherit' },
	);

	if (restore.status !== 0) {
		process.exit(restore.status ?? 1);
	}

	const modules = resolveApiModules();
	const plan = spawnSync(
		process.execPath,
		[
			path.join(repoRoot(), 'packages/scripts-ts/src/shard-api-tests.ts'),
			String(shard),
			String(total),
			...(modules === undefined ? [] : [modules.join(',')]),
		],
		{ cwd: repoRoot(), encoding: 'utf8' },
	);

	if (plan.status !== 0) {
		fail(plan.stderr.trimEnd() || 'shard plan failed');
	}

	// Log the plan diagnostic on success too, or a green shard hides its evidence.
	if (plan.stderr.trim() !== '') {
		console.error(plan.stderr.trimEnd());
	}

	const { assigned, filter } = parseShardPlan(plan.stdout);

	if (assigned === 0) {
		console.log(
			`API shard ${shard}/${total}: no selected test class; nothing to run.`,
		);
		process.exit(0);
	}

	const { code, output } = await teeCommand(
		'dotnet',
		[
			'test',
			testProject,
			'-c',
			'Test',
			'--no-build',
			'--nologo',
			'--verbosity',
			'minimal',
			'--logger',
			'console;verbosity=normal',
			'--filter',
			filter,
		],
		apiDirectory,
	);

	const message = mismatchMessage(
		assigned,
		findExecutedTotal(output),
		shard,
		total,
	);

	if (message !== null) {
		fail(message);
	}

	process.exit(code);
};

if (isDirectRun(import.meta.url)) {
	await run();
}
