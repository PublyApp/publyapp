import { spawnSync } from 'node:child_process';
import process from 'node:process';

/** One spawn/status path for the tooling scripts: a platform or reporting fix lands once. */
export const runCommand = (
	command: string,
	args: readonly string[],
	options: { cwd?: string; env?: NodeJS.ProcessEnv; capture?: boolean } = {},
) => {
	const result = spawnSync(command, [...args], {
		cwd: options.cwd,
		env: { ...process.env, ...options.env },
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
