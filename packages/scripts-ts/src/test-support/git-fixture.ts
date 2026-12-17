import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

/**
 * Runs one git command in a throwaway fixture repository and returns its
 * stdout, failing with git's own message. The timeout turns a hung git (stale
 * lock, credential prompt) into a named failure instead of a stuck worker.
 */
export const gitFixture = (cwd: string, args: string[]): string => {
	const result = spawnSync('git', args, {
		cwd,
		encoding: 'utf8',
		timeout: 30_000,
	});
	assert.equal(
		result.status,
		0,
		`git ${args.join(' ')} failed: ${result.stderr ?? result.error?.message}`,
	);
	return result.stdout;
};

/**
 * Commits every change in a fixture repository under a fixed identity, so the
 * fixture never reads the machine's git config, and returns the new SHA.
 */
export const commitFixture = (cwd: string, message: string): string => {
	gitFixture(cwd, ['add', '-A']);
	gitFixture(cwd, [
		'-c',
		'user.name=git-fixture',
		'-c',
		'user.email=git-fixture@example.invalid',
		'-c',
		'commit.gpgsign=false',
		'commit',
		'-q',
		'--allow-empty',
		'-m',
		message,
	]);
	return gitFixture(cwd, ['rev-parse', 'HEAD']).trim();
};
