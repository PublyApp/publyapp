import { describe, expect, it } from 'vitest';

import {
	parseDurationSeconds,
	parseShardLog,
	parseTimings,
	readTimings,
	serializeTimings,
} from './api-test-timings.ts';

describe('api-test-timings duration parsing', () => {
	it('reads every xUnit console duration shape', () => {
		expect(parseDurationSeconds('< 1 ms')).toBe(0.001);
		expect(parseDurationSeconds('12 ms')).toBe(0.012);
		expect(parseDurationSeconds('1 s 5 ms')).toBe(1.005);
		expect(parseDurationSeconds('1 m 2 s')).toBe(62);
		expect(parseDurationSeconds('2 m 3 s 4 ms')).toBe(123.004);
	});

	it('refuses an unknown or empty duration instead of guessing zero', () => {
		expect(parseDurationSeconds('')).toBeUndefined();
		expect(parseDurationSeconds('12')).toBeUndefined();
		expect(parseDurationSeconds('1 h')).toBeUndefined();
	});
});

describe('api-test-timings log parsing', () => {
	it('sums every executed line of a class, theory rows and duplicates included', () => {
		const log = [
			'2026-12-06T08:23:46.3223886Z   Passed A.B.FooSpec.ItShouldOne [10 ms]',
			'2026-12-06T08:23:46.3224964Z   Passed A.B.FooSpec.ItShouldTwo [< 1 ms]',
			'2026-12-06T08:23:46.3226000Z   Passed A.B.FooSpec.ItShouldOne [10 ms]',
			'2026-12-06T08:23:46.3227000Z   Failed A.B.FooSpec.ItShouldThree(cron: "0 0 3 ? * MON-FRI") [1 s 5 ms]',
			'2026-12-06T08:23:46.3228000Z   Passed A.B.FooSpecExtra.ItShouldOne [1 m 2 s]',
			'2026-12-06T08:23:46.3229000Z      Passed: 4',
			'',
		].join('\n');

		const timings = parseShardLog(log);

		expect([...timings.keys()].sort()).toEqual([
			'A.B.FooSpec',
			'A.B.FooSpecExtra',
		]);
		expect(timings.get('A.B.FooSpec')).toBeCloseTo(1.026, 3);
		expect(timings.get('A.B.FooSpecExtra')).toBe(62);
	});

	it('fails loud on a result line whose duration or class cannot be read', () => {
		expect(() =>
			parseShardLog('  Passed A.B.FooSpec.ItShouldWork [soon]'),
		).toThrow(/Cannot read the test result line/);
		expect(() => parseShardLog('  Passed NoClassHere [10 ms]')).toThrow(
			/plain class name/,
		);
	});
});

describe('api-test-timings document', () => {
	it('rejects a document that is not a class-to-seconds map', () => {
		expect(() => parseTimings('{}')).toThrow(/expected/);
		expect(() => parseTimings('{"classes":{"A.BSpec":"12"}}')).toThrow(
			/expected/,
		);
		expect(() => parseTimings('{"classes":{"A.BSpec":-1}}')).toThrow(
			/expected/,
		);
	});

	it('serializes sorted and rounded, and parses its own output', () => {
		const raw = serializeTimings(
			'ci.yml run 1',
			new Map([
				['B.CSpec', 1.23456],
				['A.BSpec', 2],
			]),
		);

		expect(raw).toContain('"source": "ci.yml run 1"');
		expect([...(parseTimings(raw) ?? new Map()).keys()]).toEqual([
			'A.BSpec',
			'B.CSpec',
		]);
		expect(parseTimings(raw).get('B.CSpec')).toBe(1.235);
	});

	it('reads the committed timings file', () => {
		const timings = readTimings();

		expect(timings.size).toBeGreaterThan(0);
		for (const seconds of timings.values()) {
			expect(seconds).toBeGreaterThan(0);
		}
	});
});
