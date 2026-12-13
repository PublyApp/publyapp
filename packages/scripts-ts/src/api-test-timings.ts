import { readFileSync } from 'node:fs';
import path from 'node:path';

import { isRecord } from './json-value.ts';
import type { JsonValue } from './json-value.ts';
import { repoRoot } from './repo-root.ts';
import { isSecondsMap } from './weighted-shard-plan.ts';

// Measured duration per API test class, the weight source for the
// duration-balanced shard plan (#2615). Only `gen-api-test-timings.ts` writes it.

export const timingsPath = (root: string = repoRoot()): string =>
	path.join(root, 'packages/scripts-ts/src/generated/api-test-timings.json');

export type Timings = Map<string, number>;

const DURATION = /^(?:(\d+) m )?(?:(\d+) s)?(?: ?(\d+) ms)?$/;

/** Parses the xUnit console duration (`[< 1 ms]`, `[12 ms]`, `[1 s 5 ms]`, `[1 m 2 s]`). */
export const parseDurationSeconds = (raw: string): number | undefined => {
	const text = raw.trim();
	if (text === '< 1 ms') {
		return 0.001;
	}
	const match = DURATION.exec(text);
	if (match === null) {
		return undefined;
	}
	const minutes = match[1];
	const seconds = match[2];
	const milliseconds = match[3];
	if (
		minutes === undefined &&
		seconds === undefined &&
		milliseconds === undefined
	) {
		return undefined;
	}
	return (
		Number(minutes ?? 0) * 60 +
		Number(seconds ?? 0) +
		Number(milliseconds ?? 0) / 1000
	);
};

// One executed test line: the console logger writes
// `  Passed Namespace.Class.Method(theory args) [12 ms]`. The class is the
// fully-qualified name before the first `(`; theory arguments may contain dots,
// spaces and parentheses, so the duration is anchored at the end instead.
const TEST_LINE =
	/\b(Passed|Failed|Skipped) ([^\s(]+)(?:\(.*\))? \[([^\]]+)\]\s*$/;

/** Sums one shard log per class; a malformed result line fails loud. */
export const parseShardLog = (output: string): Timings => {
	const timings: Timings = new Map();
	for (const line of output.split(/\r?\n/)) {
		const match = TEST_LINE.exec(line);
		if (match === null) {
			continue;
		}
		const fullyQualified = match[2];
		const duration = parseDurationSeconds(match[3]);
		if (fullyQualified === undefined || duration === undefined) {
			throw new Error(`Cannot read the test result line: ${line}`);
		}
		const separator = fullyQualified.lastIndexOf('.');
		if (separator <= 0) {
			throw new Error(
				`Cannot derive a plain class name from test: ${fullyQualified}`,
			);
		}
		const className = fullyQualified.slice(0, separator);
		timings.set(className, (timings.get(className) ?? 0) + duration);
	}
	return timings;
};

export const parseTimings = (raw: string): Timings => {
	const parsed = JSON.parse(raw) as JsonValue;
	if (!isRecord(parsed) || !isSecondsMap(parsed.classes)) {
		throw new Error(
			`${timingsPath()}: expected {"source": string, "classes": { <fqcn>: seconds }}`,
		);
	}
	return new Map(Object.entries(parsed.classes));
};

export const readTimings = (root: string = repoRoot()): Timings =>
	parseTimings(readFileSync(timingsPath(root), 'utf8'));

/** Serializes the one committed timings document, sorted for a readable diff. */
export const serializeTimings = (source: string, timings: Timings): string => {
	const classes = Object.fromEntries(
		[...timings]
			.sort(([left], [right]) => left.localeCompare(right))
			.map(([className, seconds]) => [
				className,
				Math.round(seconds * 1000) / 1000,
			]),
	);
	return `${JSON.stringify({ source, classes }, null, '\t')}\n`;
};
