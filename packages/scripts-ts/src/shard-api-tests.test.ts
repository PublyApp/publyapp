import { beforeAll, describe, expect, it } from 'vitest';

import { readTimings } from './api-test-timings.ts';
import {
	assignShards,
	CROSS_MODULE_SPECS,
	DEFAULT_SECONDS_PER_UNKNOWN_TEST,
	discoverSuite,
	filterSuiteByModules,
	MEASURED_FIXED_SECONDS,
	parseListing,
	planShard,
	readCollectionModel,
	type CollectionModel,
	type Suite,
} from './shard-api-tests.ts';

/** Mirrors the `api` matrix in `.github/workflows/ci.yml`. */
const TOTAL = 8;
const SHARDS = [1, 2, 3, 4, 5, 6, 7, 8];

/** The fixed-cost model that chose the matrix width (#2615): test phase + the fixed cost. */
const modeledJobSeconds = (
	suite: Suite,
	total: number,
	timings: ReadonlyMap<string, number>,
): number =>
	Math.max(
		...assignShards(suite, total, new Map(timings)).map(
			(plan) => plan.makespan,
		),
	) + MEASURED_FIXED_SECONDS;

describe('shard-api-tests listing', () => {
	it('counts every listed line per class (identical theory rows included) and keeps prefix-related classes apart', () => {
		const suite = parseListing(
			[
				'Test run for x.dll',
				'The following Tests are available:',
				'    A.B.FooSpec.ItShouldOne',
				'    A.B.FooSpec.ItShouldOne',
				'    A.B.FooSpec.ItShouldTwo(value: "x.y(z)")',
				'    A.B.FooSpecExtra.ItShouldOne',
				'',
			].join('\n'),
		);
		expect(suite.get('A.B.FooSpec')).toBe(3);
		expect(suite.get('A.B.FooSpecExtra')).toBe(1);
		expect(planShard(suite, 1, 1).tests).toBe(4);
		const { filter } = planShard(suite, 1, 1);
		expect(filter.split('|')).toContain('FullyQualifiedName~A.B.FooSpec.');
		expect(filter.split('|')).toContain('FullyQualifiedName~A.B.FooSpecExtra.');
	});

	it('fails loudly on a missing or unparseable listing', () => {
		expect(() => parseListing('')).toThrow(/no "The following Tests/);
		expect(() => parseListing('The following Tests are available:\n')).toThrow(
			/empty/,
		);
		expect(() =>
			parseListing(
				'The following Tests are available:\n    Outer+Inner.Spec.It',
			),
		).toThrow(/plain class name/);
	});

	it('places the heaviest classes first and keeps the shards balanced by measured duration', () => {
		const suite: Suite = new Map([
			['A.HeavySpec', 4],
			['A.SecondSpec', 4],
			['A.ThirdSpec', 4],
			['A.UnknownTenSpec', 10],
			['A.UnknownOneSpec', 1],
			['A.UnknownThreeSpec', 3],
		]);
		const timings = new Map([
			['A.HeavySpec', 100],
			['A.SecondSpec', 90],
			['A.ThirdSpec', 80],
		]);

		const assignments = assignShards(suite, 3, timings);

		const owners = new Map<string, number[]>();
		for (const assignment of assignments) {
			for (const className of assignment.classes) {
				owners.set(className, [
					...(owners.get(className) ?? []),
					assignment.shard,
				]);
			}
		}
		expect([...owners].filter(([, shards]) => shards.length !== 1)).toEqual([]);
		expect([...owners.keys()].sort()).toEqual([...suite.keys()].sort());
		const loads = assignments.map((assignment) => assignment.weight);
		const heaviest = Math.max(...timings.values());
		expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(
			heaviest,
		);
		expect(assignments).toEqual(assignShards(suite, 3, timings));
	});

	it('falls back to the test count for an unknown class and ignores a recorded zero', () => {
		const suite: Suite = new Map([
			['A.RecordedSpec', 2],
			['A.UnknownSpec', 4],
		]);

		const [recorded] = assignShards(
			suite,
			1,
			new Map([['A.RecordedSpec', 50]]),
		);
		expect(recorded?.weight).toBe(50 + 4 * DEFAULT_SECONDS_PER_UNKNOWN_TEST);

		const [zero] = assignShards(suite, 1, new Map([['A.RecordedSpec', 0]]));
		expect(zero?.weight).toBe(6 * DEFAULT_SECONDS_PER_UNKNOWN_TEST);
	});

	it('measures a shard by its slowest parallel lane, not by the summed durations', () => {
		const suite: Suite = new Map([
			['A.LongSpec', 1],
			['A.SecondSpec', 1],
			['A.ThirdSpec', 1],
			['A.FourthSpec', 1],
			['A.FifthSpec', 1],
		]);
		const timings = new Map([
			['A.LongSpec', 100],
			['A.SecondSpec', 20],
			['A.ThirdSpec', 20],
			['A.FourthSpec', 20],
			['A.FifthSpec', 20],
		]);

		const [shard] = assignShards(suite, 1, timings);

		// Four lanes: 100 | 20 | 20 | 20+20, so the test phase is the 100 s lane.
		expect(shard?.weight).toBe(180);
		expect(shard?.makespan).toBe(100);
		expect(shard?.classes).toContain('A.LongSpec');
	});

	it('shows eight CI shards beat four by more than 10 % and sit on the wall plateau', () => {
		const timings = readTimings();
		const suite: Suite = new Map([...timings.keys()].map((name) => [name, 1]));

		expect(TOTAL).toBe(8);
		expect(modeledJobSeconds(suite, 4, timings)).toBeGreaterThan(
			modeledJobSeconds(suite, TOTAL, timings) * 1.1,
		);
		// Seven and eight tie at the 112 s long pole; eight is the issue's width.
		expect(modeledJobSeconds(suite, TOTAL, timings)).toBeLessThanOrEqual(
			modeledJobSeconds(suite, 7, timings),
		);
		expect(MEASURED_FIXED_SECONDS).toBeGreaterThan(0);
	});

	it('models a two-class disabled collection as one serial unit after the parallel phase', () => {
		const suite: Suite = new Map([
			['A.OneSpec', 1],
			['A.TwoSpec', 1],
			['A.ParallelSpec', 1],
		]);
		const timings = new Map([
			['A.OneSpec', 10],
			['A.TwoSpec', 20],
			['A.ParallelSpec', 5],
		]);
		const collections: CollectionModel = {
			disabled: new Set(['Shared']),
			members: new Map([
				['A.OneSpec', 'Shared'],
				['A.TwoSpec', 'Shared'],
			]),
			maxParallelThreads: 4,
		};

		const [shard] = assignShards(suite, 1, timings, collections);

		expect(shard?.classes).toEqual([
			'A.OneSpec',
			'A.ParallelSpec',
			'A.TwoSpec',
		]);
		// The 5 s class runs in parallel; the 30 s collection then runs serially.
		expect(shard?.makespan).toBe(35);
	});

	it('expands a parallel (non-disabled) collection back to its member classes', () => {
		const suite: Suite = new Map([
			['A.OneSpec', 1],
			['A.TwoSpec', 1],
		]);
		const collections: CollectionModel = {
			disabled: new Set(),
			members: new Map([
				['A.OneSpec', 'Db'],
				['A.TwoSpec', 'Db'],
			]),
			maxParallelThreads: 4,
		};

		const [shard] = assignShards(suite, 1, new Map(), collections);

		expect(shard?.classes).toEqual(['A.OneSpec', 'A.TwoSpec']);
		const plan = planShard(suite, 1, 1, false, new Map(), collections);
		expect(plan.classes).toEqual(['A.OneSpec', 'A.TwoSpec']);
		expect(plan.filter).not.toContain('Db.');
	});

	it('reads the real assembly cap and collection attributes', () => {
		const model = readCollectionModel();

		expect(model.maxParallelThreads).toBeGreaterThan(1);
		expect(model.disabled.size).toBeGreaterThan(0);
		expect(
			model.members.get(
				'PublyApp.Api.Modules.Users.Handlers.Staff.ExportTenantUsersAsStaffSpec',
			),
		).toBe('TenantUserExport');
	});
});

describe('shard-api-tests module selection', () => {
	const suite: Suite = new Map([
		['PublyApp.Api.Modules.Posts.Handlers.CreatePostSpec', 7],
		['PublyApp.Api.Modules.Posts.Services.PostServiceSpec', 3],
		['PublyApp.Api.Modules.PostsArchive.Handlers.OldPostSpec', 2],
		['PublyApp.Api.Modules.Users.Handlers.FindUserSpec', 5],
		['PublyApp.Api.Lib.Architecture.TenantPredicateGuardSpec', 1],
		['PublyApp.Api.Lib.Utils.DateUtilsSpec', 2],
	]);

	it('keeps the selected module classes and every cross-module guard spec', () => {
		const filtered = filterSuiteByModules(suite, ['Posts']);

		expect(
			[...(filtered ?? new Map()).keys()].sort((left, right) =>
				left.localeCompare(right),
			),
		).toEqual([
			'PublyApp.Api.Lib.Architecture.TenantPredicateGuardSpec',
			'PublyApp.Api.Modules.Posts.Handlers.CreatePostSpec',
			'PublyApp.Api.Modules.Posts.Services.PostServiceSpec',
		]);
	});

	it('keeps an exact cross-module guard outside Lib/Architecture', () => {
		const withJobGuard: Suite = new Map([
			...suite,
			['PublyApp.Api.Infrastructure.Jobs.JobEnqueueBoundarySpec', 4],
		]);
		const filtered = filterSuiteByModules(withJobGuard, ['Posts']);

		expect(
			filtered?.get('PublyApp.Api.Infrastructure.Jobs.JobEnqueueBoundarySpec'),
		).toBe(4);
	});

	it('falls back to the full suite when no class matches the selection', () => {
		expect(filterSuiteByModules(suite, ['Analytics'])).toBeUndefined();
		expect(filterSuiteByModules(suite, [])).toBeUndefined();
	});

	it('falls back to the full suite when any selected module has no spec class', () => {
		// `Media` has no `*.Spec.cs`; a Media+Posts diff must not silently drop
		// Media and certify the PR with Posts tests only.
		expect(filterSuiteByModules(suite, ['Media', 'Posts'])).toBeUndefined();
	});

	it('gives every selected class to exactly one shard and an empty shard is not an error', () => {
		const filtered = filterSuiteByModules(suite, ['Posts', 'Users']);
		expect(filtered).toBeDefined();

		const owners = new Map<string, number[]>();
		let assignedTests = 0;
		for (const shard of SHARDS) {
			const plan = planShard(filtered ?? new Map(), shard, TOTAL, true);
			assignedTests += plan.tests;
			for (const className of plan.classes) {
				owners.set(className, [...(owners.get(className) ?? []), shard]);
			}
		}

		expect([...owners].filter(([, owned]) => owned.length !== 1)).toEqual([]);
		expect(
			[...owners.keys()].sort((left, right) => left.localeCompare(right)),
		).toEqual(
			[...(filtered ?? new Map()).keys()].sort((left, right) =>
				left.localeCompare(right),
			),
		);
		expect(assignedTests).toBe(16);
	});

	it('still refuses an empty shard when the full suite is expected', () => {
		const oneClass: Suite = new Map([
			['PublyApp.Api.Modules.Posts.Handlers.CreatePostSpec', 1],
		]);
		// The heaviest (only) class goes to shard 1, so shard 2 owns nothing.
		expect(planShard(oneClass, 1, TOTAL).classes).toEqual([
			'PublyApp.Api.Modules.Posts.Handlers.CreatePostSpec',
		]);
		expect(() => planShard(oneClass, 2, TOTAL)).toThrow(/owns no test classes/);
		expect(planShard(oneClass, 2, TOTAL, true)).toEqual({
			classes: [],
			tests: 0,
			weight: 0,
			makespan: 0,
			filter: '',
		});
	});
});

describe('shard-api-tests real suite', () => {
	// Real discovery: builds the Test configuration if stale, then lists it.
	// A missing project or empty listing throws instead of skipping.
	let suite: Suite;
	beforeAll(() => {
		suite = discoverSuite();
		const timings = readTimings();
		const missing = [...suite.keys()].filter((name) => !timings.has(name));
		if (missing.length > 0) {
			console.warn(
				`${missing.length} suite classes are absent from api-test-timings.json and weigh 1 s/test: ${missing.join(', ')}`,
			);
		}
	}, 900_000);

	it('selects the touched module plus the cross-module guards from the real suite', () => {
		const filtered = filterSuiteByModules(suite, ['Posts']);
		expect(filtered).toBeDefined();
		const classes = [...(filtered ?? new Map()).keys()];
		expect(classes.length).toBeGreaterThan(0);
		expect(classes.length).toBeLessThan(suite.size);

		const architecture = [...suite.keys()].filter((className) =>
			className.startsWith('PublyApp.Api.Lib.Architecture.'),
		);
		expect(architecture.length).toBeGreaterThan(0);
		// Pin: every guard name in the table must be a real spec class, so a
		// rename or deletion of one of the five fails here instead of CI.
		expect([...suite.keys()]).toEqual(
			expect.arrayContaining(CROSS_MODULE_SPECS),
		);
		for (const guard of [...architecture, ...CROSS_MODULE_SPECS]) {
			expect(classes).toContain(guard);
		}
		expect(classes).toContain(
			'PublyApp.Api.Modules.Posts.Handlers.Tenant.PostTenantFilterSpec',
		);
		expect(
			classes
				.filter(
					(className) =>
						className.startsWith('PublyApp.Api.Modules.') &&
						!className.startsWith('PublyApp.Api.Modules.Posts.'),
				)
				.sort((left, right) => left.localeCompare(right)),
		).toEqual([]);

		let selectedTests = 0;
		for (const shard of SHARDS) {
			selectedTests += planShard(
				filtered ?? new Map(),
				shard,
				TOTAL,
				true,
			).tests;
		}
		let expectedTests = 0;
		for (const tests of (filtered ?? new Map()).values()) {
			expectedTests += tests;
		}
		expect(selectedTests).toBe(expectedTests);
	}, 600_000);

	it('gives every class to exactly one shard and the union is the full suite', () => {
		const owners = new Map<string, number[]>();
		let assignedTests = 0;
		for (const shard of SHARDS) {
			const plan = planShard(suite, shard, TOTAL);
			assignedTests += plan.tests;
			for (const className of plan.classes) {
				owners.set(className, [...(owners.get(className) ?? []), shard]);
			}
		}
		const multiOwned = [...owners].filter(([, shards]) => shards.length !== 1);
		expect(multiOwned).toEqual([]);
		expect([...owners.keys()].sort()).toEqual([...suite.keys()].sort());
		let fullSuiteTests = 0;
		for (const tests of suite.values()) {
			fullSuiteTests += tests;
		}
		expect(assignedTests).toBe(fullSuiteTests);
	}, 600_000);
});
