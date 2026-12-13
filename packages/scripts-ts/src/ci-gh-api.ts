import { execFileSync } from 'node:child_process';

import type { JsonValue } from './json-value.ts';

export type GhApiResult = { status: number; stdout: string; stderr: string };
export type GhApiRunner = (args: string[], maxBuffer?: number) => GhApiResult;

/** Large enough for a verbose CI job log. */
export const GH_LOG_MAX_BUFFER = 64 * 1024 * 1024;

/** A run page or run object fits; log downloads pass GH_LOG_MAX_BUFFER. */
export const DEFAULT_GH_MAX_BUFFER = 16 * 1024 * 1024;

/** Runs `gh <args>` as given (any subcommand), optionally from `cwd`. */
export const execFileGh = (
	args: string[],
	maxBuffer = DEFAULT_GH_MAX_BUFFER,
	cwd?: string,
): GhApiResult => {
	try {
		const stdout = execFileSync('gh', args, {
			cwd,
			encoding: 'utf8',
			// stderr is returned to the caller, never echoed: an expected failure stays silent.
			stdio: ['ignore', 'pipe', 'pipe'],
			maxBuffer,
		});
		return { status: 0, stdout, stderr: '' };
	} catch (error) {
		const failure = error as {
			status?: number;
			stdout?: string;
			stderr?: string;
			message?: string;
		};
		return {
			status: typeof failure.status === 'number' ? failure.status : 1,
			stdout: failure.stdout ?? '',
			stderr: failure.stderr ?? failure.message ?? '',
		};
	}
};

export const execFileGhApi: GhApiRunner = (args, maxBuffer) =>
	execFileGh(['api', ...args], maxBuffer);

export const ghText = (
	args: string[],
	maxBuffer: number = DEFAULT_GH_MAX_BUFFER,
	run: GhApiRunner = execFileGhApi,
	command = 'gh api',
): string => {
	const result = run(args, maxBuffer);
	if (result.status !== 0) {
		throw new Error(
			`${command} failed with status ${String(result.status)}: ${result.stderr.trim()}`,
		);
	}
	return result.stdout;
};

export const ghJson = <T = JsonValue>(
	args: string[],
	maxBuffer: number = DEFAULT_GH_MAX_BUFFER,
	run: GhApiRunner = execFileGhApi,
	command = 'gh api',
): T => JSON.parse(ghText(args, maxBuffer, run, command)) as T;
