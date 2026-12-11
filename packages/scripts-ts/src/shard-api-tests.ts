import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { readTimings } from './api-test-timings.ts';
import type { Timings } from './api-test-timings.ts';
import { isDirectRun } from './is-direct-run.ts';
import { repoRoot } from './repo-root.ts';
import { planWeighted } from './weighted-shard-plan.ts';

// Splits the API integration suite into duration-balanced shards for the
// central CI `api` lane (#1947, re-balanced by wall time in #2615). The weight
// is the class's measured duration from `api-test-timings.json`; a class absent
// from it falls back to its listed test count. xUnit semantics are modelled:
// a collection's classes run serially as one unit, and a `DisableParallelization`
// collection runs after the parallel phase, one at a time.
//
//   node packages/scripts-ts/src/shard-api-tests.ts <shard> <total>
//
// prints `tests=<assigned test count>` and `filter=<dotnet test --filter>` on
// stdout. The shard job runs that filter and fails unless the executed total
// equals the assigned count.

/** A new class weighs one second per test; a shard also pays 60 s of fixed setup. */
export const DEFAULT_SECONDS_PER_UNKNOWN_TEST = 1;
// Run 48702934607 (8 shards): job setup ~20 s, restore 10-17 s, Postgres start 8-11 s,
// template build ~10 s, and 89-124 s of build + listing. The build now happens once in
// CI quality (.NET) (#2710), leaving ~50-58 s plus the listing and artifact download:
// 60 s, to be re-measured from the first CI run of the build-once lanes.
export const MEASURED_FIXED_SECONDS = 60;

const LISTING_HEADER = 'The following Tests are available:';
const CLASS_NAME = /^[A-Za-z_]\w*(\.[A-Za-z_]\w*)+$/;
const MODULE_NAME = /^[A-Za-z][A-Za-z0-9]*$/;

/** Listed test count per fully-qualified class name. */
export type Suite = Map<string, number>;

/**
 * Discovers the real suite and lists the API test project. It builds (if stale),
 * unless `prebuilt` says the `Test` output was built by an earlier CI job (#2710).
 */
export const discoverSuite = (
	root: string = repoRoot(),
	prebuilt = false,
): Suite => {
	const result = spawnSync(
		'dotnet',
		[
			'test',
			'Tests/PublyApp.Api.Tests.csproj',
			'-c',
			'Test',
			'--no-restore',
			...(prebuilt ? ['--no-build'] : []),
			'--nologo',
			'--list-tests',
		],
		{
			cwd: path.join(root, 'apps/api'),
			encoding: 'utf8',
			maxBuffer: 256 * 1024 * 1024,
			env: {
				...process.env,
				APP_ROLE: 'all',
				ASPNETCORE_ENVIRONMENT: 'Testing',
				// The listing header is parsed as English text.
				DOTNET_CLI_UI_LANGUAGE: 'en',
			},
		},
	);
	if (result.error !== undefined) {
		throw result.error;
	}
	if (result.status !== 0) {
		throw new Error(
			`API test discovery failed (exit ${result.status}):\n${result.stdout.slice(-4000)}${result.stderr}`,
		);
	}
	return parseListing(result.stdout);
};

/**
 * Counts every listed line per class: theory rows whose display names collide are
 * listed repeatedly and all execute, so the listing count equals the executed count.
 */
export const parseListing = (output: string): Suite => {
	const lines = output.split(/\r?\n/);
	const header = lines.indexOf(LISTING_HEADER);
	if (header === -1) {
		throw new Error(`Test listing has no "${LISTING_HEADER}" section`);
	}
	const suite: Suite = new Map();
	for (const line of lines.slice(header + 1)) {
		if (line.trim() === '') {
			continue;
		}
		if (!line.startsWith('    ')) {
			throw new Error(`Unexpected line in test listing: ${line}`);
		}
		const test = line.trim();
		const methodName = test.split('(')[0] ?? test;
		const className = methodName.slice(0, methodName.lastIndexOf('.'));
		if (!CLASS_NAME.test(className)) {
			throw new Error(`Cannot derive a plain class name from test: ${test}`);
		}
		suite.set(className, (suite.get(className) ?? 0) + 1);
	}
	if (suite.size === 0) {
		throw new Error('Test listing is empty');
	}
	return suite;
};

/** The xUnit collection a class belongs to, and the assembly's parallel cap. */
export type CollectionModel = {
	disabled: Set<string>;
	members: Map<string, string>;
	maxParallelThreads: number;
};

const COLLECTION_ATTRIBUTE =
	/\[(CollectionDefinition|Collection)\(([^\]]*?)\)\]/g;
const CLASS_AFTER = /\bclass\s+([\w.]+)/;

const collectFromSource = (model: CollectionModel, text: string): void => {
	const namespace = /\bnamespace\s+([\w.]+)/.exec(text)?.[1];
	const threads = /MaxParallelThreads\s*=\s*(\d+)/.exec(text)?.[1];
	if (threads !== undefined) {
		model.maxParallelThreads = Number(threads);
	}
	for (const match of text.matchAll(COLLECTION_ATTRIBUTE)) {
		const args = match[2] ?? '';
		const name =
			/^\s*"([^"]+)"/.exec(args)?.[1] ??
			/^\s*nameof\(\s*(\w+)\s*\)/.exec(args)?.[1];
		if (name === undefined) {
			throw new Error(
				`Cannot parse the collection name in [${match[1] ?? ''}(${args})]; use a string literal or nameof(...)`,
			);
		}
		if (match[1] === 'CollectionDefinition') {
			if (/DisableParallelization\s*=\s*true/.test(args)) {
				model.disabled.add(name);
			}
			continue;
		}
		const className = CLASS_AFTER.exec(text.slice(match.index))?.[1];
		if (className !== undefined) {
			model.members.set(
				namespace === undefined ? className : `${namespace}.${className}`,
				name,
			);
		}
	}
};

export const readCollectionModel = (
	root: string = repoRoot(),
): CollectionModel => {
	const apiRoot = path.join(root, 'apps', 'api');
	const model: CollectionModel = {
		disabled: new Set(),
		members: new Map(),
		maxParallelThreads: 1,
	};
	for (const file of readdirSync(apiRoot, {
		recursive: true,
		encoding: 'utf8',
	})) {
		if (file.endsWith('.Spec.cs') || file.endsWith('AssemblyInfo.cs')) {
			collectFromSource(
				model,
				readFileSync(path.join(apiRoot, file), 'utf8').replace(/\s+/g, ' '),
			);
		}
	}
	return model;
};

export type ShardPlan = {
	classes: string[];
	tests: number;
	weight: number;
	/** Parallel lanes' makespan plus the disabled tail; a lower bound. */
	makespan: number;
	filter: string;
};

export type ShardAssignment = ShardPlan & {
	shard: number;
};

type Unit = { classes: string[]; count: number; weight: number };

const collectionUnits = (
	suite: Suite,
	timings: Timings,
	collections: CollectionModel,
): Map<string, Unit> => {
	const units = new Map<string, Unit>();
	for (const [className, tests] of suite) {
		const key = collections.members.get(className) ?? className;
		const unit = units.get(key) ?? { classes: [], count: 0, weight: 0 };
		const recorded = timings.get(className);
		unit.classes.push(className);
		unit.count += tests;
		unit.weight +=
			recorded !== undefined && recorded > 0
				? recorded
				: tests * DEFAULT_SECONDS_PER_UNKNOWN_TEST;
		units.set(key, unit);
	}
	return units;
};

const placeSerialUnits = (
	units: Map<string, Unit>,
	parallel: readonly { makespan: number }[],
	collections: CollectionModel,
) => {
	const serial = parallel.map(() => 0);
	const extras = parallel.map((): Unit[] => []);
	for (const [key, unit] of units) {
		if (!collections.disabled.has(key)) {
			continue;
		}
		let target = 0;
		for (let index = 1; index < parallel.length; index += 1) {
			const load = (parallel[index]?.makespan ?? 0) + (serial[index] ?? 0);
			const best = (parallel[target]?.makespan ?? 0) + (serial[target] ?? 0);
			if (load < best - 1e-9) {
				target = index;
			}
		}
		serial[target] = (serial[target] ?? 0) + unit.weight;
		extras[target]?.push(unit);
	}
	return { serial, extras };
};

export const assignShards = (
	suite: Suite,
	total: number,
	timings: Timings = readTimings(),
	collections: CollectionModel = readCollectionModel(),
): ShardAssignment[] => {
	if (!Number.isInteger(total) || total < 1) {
		throw new Error(`shard total must be a positive integer, got ${total}`);
	}
	const units = collectionUnits(suite, timings, collections);
	const parallel = planWeighted(
		[...units]
			.filter(([key]) => !collections.disabled.has(key))
			.map(([key, unit]) => ({
				key,
				count: unit.count,
				recorded: unit.weight,
			})),
		total,
		0,
		collections.maxParallelThreads,
	);
	const { serial, extras } = placeSerialUnits(units, parallel, collections);
	return parallel.map((shard, index) => {
		const extra = extras[index] ?? [];
		const serialSeconds = serial[index] ?? 0;
		let extraTests = 0;
		for (const unit of extra) {
			extraTests += unit.count;
		}
		return {
			shard: index + 1,
			classes: [
				...shard.items.flatMap((key) => units.get(key)?.classes ?? [key]),
				...extra.flatMap((unit) => unit.classes),
			].sort(),
			tests: shard.tests + extraTests,
			weight: shard.weight + serialSeconds,
			makespan: shard.makespan + serialSeconds,
			filter: '',
		};
	});
};

const MODULE_NAMESPACE = 'PublyApp.Api.Modules.';

// Specs outside `Modules/` that read every module, the whole assembly or the
// EF model, so an X-only PR must run them or it certifies a change they would
// reject. `Lib/Architecture/` guards reflect the assembly and the EF model and
// scan all of `Modules/**` (tenant predicates, publication writers, canary
// wiring, handler contracts, service conventions). The five exact names below
// live outside that folder and read across modules, `apps/api` or the assembly:
//   - JobEnqueueBoundarySpec: every `apps/api/**/*.cs` writes to job_queue
//   - OpenTelemetryLogPathGuardSpec: every `apps/api/**/*.cs` OTel token
//   - ServiceAttributeRegistrationSpec: every type in the API assembly
//   - RequireTenantScopeSpec: multi-module tenant guard whose ForTenant reads
//     throw on an unscoped context (outside `Modules/`)
//   - EndpointRateLimitAssignmentsSpec: pins the rate-limit policies of
//     Users/AuditLogs/Roles/Invitations/Uploads endpoints on the route graph
export const CROSS_MODULE_SPEC_PREFIXES = ['PublyApp.Api.Lib.Architecture.'];

export const CROSS_MODULE_SPECS = [
	'PublyApp.Api.Infrastructure.Jobs.JobEnqueueBoundarySpec',
	'PublyApp.Api.Lib.Diagnostics.OpenTelemetryLogPathGuardSpec',
	'PublyApp.Api.Lib.DI.ServiceAttributeRegistrationSpec',
	'PublyApp.Api.Data.DbContext.RequireTenantScopeSpec',
	'PublyApp.Api.Lib.RateLimiting.EndpointRateLimitAssignmentsSpec',
];

const isCrossModuleSpec = (className: string): boolean =>
	CROSS_MODULE_SPEC_PREFIXES.some((prefix) => className.startsWith(prefix)) ||
	CROSS_MODULE_SPECS.includes(className);

/**
 * Keeps the spec classes of the selected modules plus the cross-module guards.
 *
 * Returns `undefined` when the selection cannot be honoured: no class at all,
 * or any selected module without a spec class of its own. The caller then runs
 * the whole suite rather than silently dropping one module (a `Media,Posts`
 * diff where Media has no specs used to run Posts only).
 */
export const filterSuiteByModules = (
	suite: Suite,
	modules: readonly string[],
): Suite | undefined => {
	if (modules.length === 0) {
		return undefined;
	}
	const prefixes = new Map(
		modules.map((module) => [module, `${MODULE_NAMESPACE}${module}.`]),
	);
	const matched = new Set<string>();
	const filtered: Suite = new Map();
	for (const [className, tests] of suite) {
		const module = [...prefixes].find(([, prefix]) =>
			className.startsWith(prefix),
		)?.[0];
		if (module !== undefined) {
			matched.add(module);
			filtered.set(className, tests);
		} else if (isCrossModuleSpec(className)) {
			filtered.set(className, tests);
		}
	}
	if (filtered.size === 0 || matched.size !== modules.length) {
		return undefined;
	}
	return filtered;
};

export const planShard = (
	suite: Suite,
	shard: number,
	total: number,
	allowEmpty = false,
	timings: Timings = readTimings(),
	collections: CollectionModel = readCollectionModel(),
): ShardPlan => {
	const assignment = assignShards(suite, total, timings, collections)[
		shard - 1
	];
	if (assignment === undefined) {
		throw new Error(`Shard ${shard}/${total} does not exist`);
	}
	const { classes, tests, weight, makespan } = assignment;
	if (classes.length === 0) {
		if (!allowEmpty) {
			throw new Error(`Shard ${shard}/${total} owns no test classes`);
		}
		// A partial (PR) selection can legitimately miss a whole shard; the
		// union across every shard is still exactly the selected suite.
		return { classes: [], tests: 0, weight: 0, makespan: 0, filter: '' };
	}
	// The trailing dot keeps `Ns.FooSpec` from also matching `Ns.FooSpecExtra`.
	const filter = classes
		.map((className) => `FullyQualifiedName~${className}.`)
		.join('|');
	return { classes, tests, weight, makespan, filter };
};

if (isDirectRun(import.meta.url)) {
	const shard = Number(process.argv[2]);
	const total = Number(process.argv[3]);
	const modulesArg = process.argv[4];
	if (
		!Number.isInteger(shard) ||
		!Number.isInteger(total) ||
		shard < 1 ||
		shard > total
	) {
		console.error(
			'usage: shard-api-tests.ts <shard> <total> [module,module]  (1 <= shard <= total)',
		);
		process.exit(2);
	}
	const modules =
		modulesArg === undefined || modulesArg === ''
			? undefined
			: modulesArg.split(',').filter((module) => module !== '');
	if (
		modules !== undefined &&
		(modules.length === 0 ||
			!modules.every((module) => MODULE_NAME.test(module)))
	) {
		console.error(`invalid module selection: ${modulesArg}`);
		process.exit(2);
	}
	let suite = discoverSuite(
		repoRoot(),
		process.env['API_TEST_PREBUILT'] === '1',
	);
	let selectedModules: string[] | undefined;
	if (modules !== undefined) {
		const filtered = filterSuiteByModules(suite, modules);
		if (filtered === undefined) {
			console.error(
				`cannot honour the ${modules.join(', ')} selection (a selected module has no spec class); running the full suite`,
			);
		} else {
			suite = filtered;
			selectedModules = modules;
		}
	}
	const plan = planShard(suite, shard, total, selectedModules !== undefined);
	console.error(
		`API shard ${shard}/${total}: ${plan.classes.length} classes, ${plan.tests} tests, ${plan.weight.toFixed(1)} s of work, modelled wall ~${(plan.makespan + MEASURED_FIXED_SECONDS).toFixed(0)} s (test phase ${plan.makespan.toFixed(1)} s + ${MEASURED_FIXED_SECONDS} s fixed)${selectedModules === undefined ? '' : ` (selection: ${selectedModules.join(', ')})`}`,
	);
	console.log(`tests=${plan.tests}`);
	console.log(`filter=${plan.filter}`);
}
