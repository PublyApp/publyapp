import { spawnSync } from 'node:child_process';

/** The shared spawn/status helper: a platform or reporting fix lands once. */
export const runCommand = (
	command: string,
	args: readonly string[],
	options: { cwd?: string; env?: NodeJS.ProcessEnv; capture?: boolean } = {},
) => {
	const result = spawnSync(command, [...args], {
		cwd: options.cwd,
		env: options.env ? { ...process.env, ...options.env } : undefined,
		encoding: 'utf8',
		stdio: options.capture ? 'pipe' : 'inherit',
	});
	return {
		status: result.status,
		stdout: result.stdout ?? '',
		stderr: result.stderr ?? '',
		error: result.error,
	};
};
/** Capture mode for callers whose contract is "stdout, or a failure naming the command". */
export const runCommandOrThrow = (
	command: string,
	args: readonly string[],
	options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): string => {
	const result = runCommand(command, args, { ...options, capture: true });
	if (result.error !== undefined || result.status !== 0) {
		throw new Error(
			`${command} ${args.join(' ')} failed: ${result.error?.message ?? result.stderr}`,
		);
	}
	return result.stdout;
};
