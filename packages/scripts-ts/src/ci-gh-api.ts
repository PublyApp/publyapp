import { execFileSync } from 'node:child_process';

// Shared `gh api` port/adapter; its own module keeps the develop push
// certification from importing the whole e2e cleanup.
export type GhApiResult = { status: number; stdout: string; stderr: string };
export type GhApiRunner = (args: string[]) => GhApiResult;
export const execFileGhApi: GhApiRunner = (args) => {
	try {
		const stdout = execFileSync('gh', ['api', ...args], { encoding: 'utf8' });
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
