import { readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import type { JsonValue } from './json-value.ts';
import { repoRoot } from './repo-root.ts';

export type NonVitestCommand = {
	id: number;
	argv: string[];
};

const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';

const command = (id: number, argv: string[]): NonVitestCommand => ({
	id,
	argv,
});

type FrontPackage = {
	ciNonVitestCommandInventory?: JsonValue;
};

const frontPackage = JSON.parse(
	readFileSync(path.join(repoRoot(), 'apps/front/package.json'), 'utf8'),
) as FrontPackage;

if (!Array.isArray(frontPackage.ciNonVitestCommandInventory)) {
	throw new Error(
		'apps/front/package.json must define ciNonVitestCommandInventory',
	);
}

const packageInventory = frontPackage.ciNonVitestCommandInventory;
const packageCommand = (value: JsonValue, index: number): NonVitestCommand => {
	if (
		!Array.isArray(value) ||
		value.length === 0 ||
		!value.every((part): part is string => typeof part === 'string')
	) {
		throw new Error(
			`apps/front/package.json has malformed non-Vitest command ${index + 1}`,
		);
	}
	const [file, ...args] = value;
	return command(index + 1, [file === 'pnpm' ? pnpm : file, ...args]);
};

export const NON_VITEST_COMMAND_COUNT = 30;
export const NON_VITEST_COMMANDS = packageInventory.map(packageCommand);

export const validateNonVitestManifest = (
	commands: NonVitestCommand[],
): void => {
	if (commands.length !== NON_VITEST_COMMAND_COUNT) {
		throw new Error(
			'non-Vitest command manifest must contain exactly 30 commands',
		);
	}
	for (const [index, expected] of NON_VITEST_COMMANDS.entries()) {
		const actual = commands[index];
		if (
			actual === undefined ||
			actual.id !== expected.id ||
			JSON.stringify(actual.argv) !== JSON.stringify(expected.argv)
		) {
			throw new Error(
				`non-Vitest command manifest differs at command ${expected.id}`,
			);
		}
	}
};
