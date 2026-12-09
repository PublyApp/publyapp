// #2675: every server function validates its input through parseServerInput,
// so a bad request always fails with the API's field codes, never raw zod text.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, test } from 'vitest';

const srcDir = fileURLToPath(new URL('../..', import.meta.url));
const VALIDATOR_CALL = '.validator(';

const productionFiles = (dir: string): string[] =>
	readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			return productionFiles(full);
		}
		if (/\.tsx?$/.test(entry.name) && !/\.(test|spec|gen)\./.test(entry.name)) {
			return [full];
		}
		return [];
	});

/** The text of each `.validator( ... )` call, up to its matching parenthesis. */
const validatorCalls = (source: string): string[] => {
	const calls: string[] = [];
	let from = source.indexOf(VALIDATOR_CALL);
	while (from !== -1) {
		const start = from + VALIDATOR_CALL.length;
		let depth = 1;
		let end = start;
		while (end < source.length && depth > 0) {
			if (source[end] === '(') {
				depth += 1;
			} else if (source[end] === ')') {
				depth -= 1;
			}
			end += 1;
		}
		calls.push(source.slice(start, end));
		from = source.indexOf(VALIDATOR_CALL, end);
	}
	return calls;
};

describe('server function validators', () => {
	test('every .validator() goes through parseServerInput', () => {
		const offenders: string[] = [];
		let seen = 0;
		for (const file of productionFiles(srcDir)) {
			for (const call of validatorCalls(readFileSync(file, 'utf8'))) {
				seen += 1;
				if (!call.includes('parseServerInput(')) {
					offenders.push(path.relative(srcDir, file));
				}
			}
		}
		expect(seen).toBeGreaterThan(0);
		expect(offenders).toEqual([]);
	});
});
