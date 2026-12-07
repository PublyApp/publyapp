import { isRecord } from './json-value.ts';
import type { JsonValue } from './json-value.ts';

// Shared duration-balanced partition (#2615): whole units heaviest-first on the
// shard whose next lane finishes earliest. `lanesPerShard` > 1 models a runner
// that executes several units at once (the API runner allows four xUnit
// collections), so a shard costs its slowest lane, not the sum of its units.

export type WeightedUnit = {
	key: string;
	count: number;
	/** Measured seconds for the whole unit; `undefined` when unmeasured. */
	recorded: number | undefined;
};

export type PlannedShard = {
	items: string[];
	tests: number;
	weight: number;
	/** Slowest lane: the predicted test phase with parallel lanes. */
	makespan: number;
};

/** A durations artifact or the committed timings: finite, non-negative seconds. */
export const isSecondsMap = (
	value: JsonValue,
): value is Record<string, number> =>
	isRecord(value) &&
	Object.values(value).every(
		(seconds) =>
			typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0,
	);

/** A recorded 0 is missing data, not a weight: fall back to the test count. */
const weightOf = (unit: WeightedUnit, fallback: number): number =>
	unit.recorded !== undefined && unit.recorded > 0
		? unit.recorded
		: unit.count * fallback;

// Float sums of millisecond durations differ in the last bits; ties must stay ties.
const EPSILON = 1e-9;
const before = (left: number, right: number): boolean => left < right - EPSILON;

type Shard = { lanes: number[]; items: string[]; tests: number; load: number };
type Placement = {
	shard: number;
	lane: number;
	makespan: number;
	load: number;
};

const lightest = (lanes: readonly number[]): number => {
	let lane = 0;
	for (let index = 1; index < lanes.length; index += 1) {
		if ((lanes[index] ?? 0) < (lanes[lane] ?? 0) - EPSILON) {
			lane = index;
		}
	}
	return lane;
};

/** Earliest-finishing shard/lane for one more unit; ties go to lower load then shard. */
const bestPlacement = (shards: readonly Shard[], weight: number): Placement => {
	let best: Placement | undefined;
	for (const [index, shard] of shards.entries()) {
		const lane = lightest(shard.lanes);
		const makespan = Math.max(
			...shard.lanes,
			(shard.lanes[lane] ?? 0) + weight,
		);
		const load = shard.load + weight;
		if (
			best === undefined ||
			before(makespan, best.makespan) ||
			(!before(best.makespan, makespan) &&
				(before(load, best.load) ||
					(!before(best.load, load) && index < best.shard)))
		) {
			best = { shard: index, lane, makespan, load };
		}
	}
	if (best === undefined) {
		throw new Error('no shard to assign a unit to');
	}
	return best;
};

/** Assigns every unit to exactly one shard, heaviest first; deterministic. */
export const planWeighted = (
	units: readonly WeightedUnit[],
	shardCount: number,
	fallbackSecondsPerTest: number,
	lanesPerShard = 1,
): PlannedShard[] => {
	if (!Number.isInteger(shardCount) || shardCount < 1) {
		throw new Error(
			`shard count must be a positive integer, got ${shardCount}`,
		);
	}
	if (!Number.isInteger(lanesPerShard) || lanesPerShard < 1) {
		throw new Error(
			`lanes per shard must be a positive integer, got ${lanesPerShard}`,
		);
	}
	const shards: Shard[] = Array.from({ length: shardCount }, () => ({
		lanes: Array.from({ length: lanesPerShard }, () => 0),
		items: [],
		tests: 0,
		load: 0,
	}));
	const sorted = units
		.map((unit) => ({
			key: unit.key,
			tests: unit.count,
			weight: weightOf(unit, fallbackSecondsPerTest),
		}))
		.sort(
			(left, right) =>
				right.weight - left.weight || left.key.localeCompare(right.key),
		);
	for (const unit of sorted) {
		const best = bestPlacement(shards, unit.weight);
		const target = shards[best.shard];
		if (target === undefined) {
			throw new Error(`shard ${best.shard + 1} disappeared during planning`);
		}
		target.lanes[best.lane] = (target.lanes[best.lane] ?? 0) + unit.weight;
		target.items.push(unit.key);
		target.tests += unit.tests;
		target.load += unit.weight;
	}
	return shards.map((shard) => ({
		items: shard.items.sort(),
		tests: shard.tests,
		weight: shard.load,
		makespan: Math.max(...shard.lanes),
	}));
};
