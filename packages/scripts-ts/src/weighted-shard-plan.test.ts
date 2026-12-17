import { describe, expect, it } from 'vitest';

import {
	isSecondsMap,
	planWeighted,
	type WeightedUnit,
} from './weighted-shard-plan.ts';

const unit = (
	key: string,
	recorded: number | undefined,
	count = 1,
): WeightedUnit => ({ key, count, recorded });

describe('weighted-shard-plan validator', () => {
	it('accepts only a finite, non-negative file-to-seconds map', () => {
		expect(isSecondsMap({ 'a.spec.ts': 0, 'b.spec.ts': 12.5 })).toBe(true);
		expect(isSecondsMap({ 'a.spec.ts': -1 })).toBe(false);
		expect(isSecondsMap({ 'a.spec.ts': Number.NaN })).toBe(false);
		expect(isSecondsMap({ 'a.spec.ts': '12' })).toBe(false);
		expect(isSecondsMap([1, 2])).toBe(false);
		expect(isSecondsMap(null)).toBe(false);
	});
});

describe('weighted-shard-plan placement', () => {
	it('is the deterministic heaviest-first LPT with one lane per shard', () => {
		const units = [
			unit('e2e/a.spec.ts', 50),
			unit('e2e/b.spec.ts', 40),
			unit('e2e/c.spec.ts', 30),
			unit('e2e/d.spec.ts', 20),
			unit('e2e/e.spec.ts', 10),
			unit('e2e/f.spec.ts', 10),
		];

		const first = planWeighted(units, 3, 0);
		const second = planWeighted([...units].reverse(), 3, 0);

		expect(first).toEqual(second);
		expect(first.map((shard) => shard.items)).toEqual([
			['e2e/a.spec.ts', 'e2e/f.spec.ts'],
			['e2e/b.spec.ts', 'e2e/e.spec.ts'],
			['e2e/c.spec.ts', 'e2e/d.spec.ts'],
		]);
		expect(first.map((shard) => shard.weight)).toEqual([60, 50, 50]);
	});

	it('costs a shard its slowest lane when the runner runs several units at once', () => {
		const units = [
			unit('A.LongSpec', 100),
			unit('A.SecondSpec', 20),
			unit('A.ThirdSpec', 20),
			unit('A.FourthSpec', 20),
			unit('A.FifthSpec', 20),
		];

		const [shard] = planWeighted(units, 1, 0, 4);

		expect(shard?.weight).toBe(180);
		expect(shard?.makespan).toBe(100);
	});

	it('falls back to count times the per-test estimate for an absent or zero weight', () => {
		const [shard] = planWeighted(
			[unit('A.RecordedSpec', 0, 2), unit('A.UnknownSpec', undefined, 3)],
			1,
			2,
		);

		expect(shard?.weight).toBe(10);
		expect(shard?.tests).toBe(5);
	});

	it('refuses a shard count or lane count below one', () => {
		expect(() => planWeighted([], 0, 1)).toThrow(/shard count/);
		expect(() => planWeighted([], 1, 1, 0)).toThrow(/lanes per shard/);
	});
});
