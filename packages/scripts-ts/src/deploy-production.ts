import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { isDirectRun } from './is-direct-run.ts';
import {
	COMPOSE_FILE,
	parseReleaseSha,
	pinReleaseTag,
	releaseCommitMessage,
	releaseImageRefs,
} from './production-release-policy.ts';

// Puts one release on the `production` branch, which Dokploy deploys on push
// (issue #2821). Run by `.github/workflows/deploy-production.yml` after the
// owner approves the `production` environment:
//
//   node packages/scripts-ts/src/deploy-production.ts <full develop SHA>
//
// It refuses a SHA that is not on develop or whose images are missing, then
// commits `dokploy.yml` from that SHA, pinned to it, as the only file of the
// branch. A rollback is the same command with an older SHA.

/** Port: where a release comes from (develop). */
export interface IReleaseSource {
	isOnDevelop(sha: string): boolean;
	readCompose(sha: string): string;
}

/** Port: the registry the release images live in. */
export interface IReleaseImageRegistry {
	has(imageRef: string): boolean;
}

/** Port: the branch Dokploy deploys. Returns the commit it wrote. */
export interface IProductionBranch {
	publish(compose: string, message: string): string;
}

/** Port: how a commit reaches a branch of the remote (plain or authenticated). */
export interface IBranchPush {
	push(cwd: string, commit: string, branch: string): void;
}

/** The service: the one place that decides whether a release may ship. */
export class ProductionRelease {
	readonly #source: IReleaseSource;
	readonly #registry: IReleaseImageRegistry;
	readonly #branch: IProductionBranch;

	constructor(
		source: IReleaseSource,
		registry: IReleaseImageRegistry,
		branch: IProductionBranch,
	) {
		this.#source = source;
		this.#registry = registry;
		this.#branch = branch;
	}

	/** Ships `sha` to the production branch and returns the commit written. */
	deploy(sha: string): string {
		if (!this.#source.isOnDevelop(sha)) {
			throw new Error(
				`${sha} is not on develop: only a commit merged to develop can go to production.`,
			);
		}

		const missing = releaseImageRefs(sha).filter(
			(imageRef) => !this.#registry.has(imageRef),
		);
		if (missing.length > 0) {
			throw new Error(
				`no image for ${sha}: ${missing.join(', ')}. Deploy a commit whose "publish deploy images" run succeeded (a commit that only touches docs publishes none).`,
			);
		}

		const compose = pinReleaseTag(this.#source.readCompose(sha), sha);
		return this.#branch.publish(compose, releaseCommitMessage(sha));
	}
}

interface CommandResult {
	status: number | null;
	stdout: string;
	stderr: string;
}

const run = (
	command: string,
	args: readonly string[],
	cwd: string,
	input?: string,
	env?: NodeJS.ProcessEnv,
): CommandResult => {
	const result = spawnSync(command, [...args], {
		cwd,
		input,
		env: env === undefined ? process.env : { ...process.env, ...env },
		encoding: 'utf8',
		stdio: 'pipe',
		maxBuffer: 16 * 1024 * 1024,
	});
	if (result.error !== undefined) {
		throw new Error(`${command} ${args.join(' ')}: ${result.error.message}`);
	}
	return {
		status: result.status,
		stdout: result.stdout,
		stderr: result.stderr,
	};
};

const runOrThrow = (
	command: string,
	args: readonly string[],
	cwd: string,
	input?: string,
	env?: NodeJS.ProcessEnv,
): string => {
	const result = run(command, args, cwd, input, env);
	if (result.status !== 0) {
		throw new Error(
			`${command} ${args.join(' ')} failed: ${result.stderr.trim()}`,
		);
	}
	return result.stdout;
};

/** Adapter: develop as the CI checkout sees it (`origin/develop`). */
export class GitReleaseSourceAdapter implements IReleaseSource {
	readonly #cwd: string;

	constructor(cwd: string) {
		this.#cwd = cwd;
	}

	isOnDevelop(sha: string): boolean {
		const result = run(
			'git',
			['merge-base', '--is-ancestor', sha, 'origin/develop'],
			this.#cwd,
		);
		if (result.status === 0 || result.status === 1) {
			return result.status === 0;
		}
		throw new Error(
			`could not tell whether ${sha} is on develop: ${result.stderr.trim()}`,
		);
	}

	readCompose(sha: string): string {
		return runOrThrow('git', ['show', `${sha}:${COMPOSE_FILE}`], this.#cwd);
	}
}

const MISSING_IMAGE = /not found|manifest unknown/i;

/** Adapter: GHCR through `docker buildx imagetools` (needs a GHCR login). */
export class ImagetoolsRegistryAdapter implements IReleaseImageRegistry {
	readonly #cwd: string;

	constructor(cwd: string) {
		this.#cwd = cwd;
	}

	has(imageRef: string): boolean {
		const result = run(
			'docker',
			['buildx', 'imagetools', 'inspect', imageRef],
			this.#cwd,
		);
		if (result.status === 0) {
			return true;
		}
		if (MISSING_IMAGE.test(result.stderr)) {
			return false;
		}
		throw new Error(
			`could not read ${imageRef} from the registry: ${result.stderr.trim()}`,
		);
	}
}

/** Adapter: a plain `git push` to `origin` (no force, so non-fast-forward fails). */
export class GitOriginPushAdapter implements IBranchPush {
	push(cwd: string, commit: string, branch: string): void {
		runOrThrow(
			'git',
			['push', 'origin', `${commit}:refs/heads/${branch}`],
			cwd,
		);
	}
}

/** GitHub's published ed25519 host key, pinned so no key is trusted on first use. */
export const GITHUB_KNOWN_HOSTS =
	'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl\n';

/** The ssh command for a key file and a known_hosts file, with host checking on. */
export const sshCommand = (keyFile: string, knownHosts: string): string =>
	`ssh -i ${keyFile} -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=${knownHosts}`;

/**
 * Adapter: `git push` over SSH with the deploy key, the only credential the
 * `production` ruleset lets write the branch. The key lives in a 0700 temp
 * directory for the length of the push and is always removed; it is never
 * logged (git's error text carries no key material).
 */
export class GitSshDeployKeyPushAdapter implements IBranchPush {
	readonly #privateKey: string;
	readonly #remote: string;

	constructor(privateKey: string, remote: string) {
		this.#privateKey = privateKey;
		this.#remote = remote;
	}

	push(cwd: string, commit: string, branch: string): void {
		const dir = mkdtempSync(path.join(os.tmpdir(), 'deploy-key-'));
		try {
			const keyFile = path.join(dir, 'key');
			const knownHosts = path.join(dir, 'known_hosts');
			writeFileSync(keyFile, `${this.#privateKey.trim()}\n`, { mode: 0o600 });
			writeFileSync(knownHosts, GITHUB_KNOWN_HOSTS, { mode: 0o600 });
			runOrThrow(
				'git',
				['push', this.#remote, `${commit}:refs/heads/${branch}`],
				cwd,
				undefined,
				{ GIT_SSH_COMMAND: sshCommand(keyFile, knownHosts) },
			);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}
}

const PRODUCTION_REMOTE = 'git@github.com:PublyApp/publyapp.git';

const requireDeployKey = (): string => {
	const key = process.env.PRODUCTION_DEPLOY_KEY;
	if (key === undefined || key.trim() === '') {
		throw new Error(
			'PRODUCTION_DEPLOY_KEY is not set: the push needs the deploy key.',
		);
	}
	return key;
};

/**
 * Adapter: the `production` branch of `origin`. It holds one file, the pinned
 * compose file; each release is a new commit on top of the last, so the branch
 * history is the deploy log. Plumbing only: the checkout is never touched, and
 * a push that is not a fast-forward is refused by git rather than forced.
 */
export class GitProductionBranchAdapter implements IProductionBranch {
	readonly #cwd: string;
	readonly #branch: string;
	readonly #pusher: IBranchPush;

	constructor(
		cwd: string,
		pusher: IBranchPush = new GitOriginPushAdapter(),
		branch = 'production',
	) {
		this.#cwd = cwd;
		this.#pusher = pusher;
		this.#branch = branch;
	}

	publish(compose: string, message: string): string {
		const git = (args: readonly string[], input?: string): string =>
			runOrThrow('git', args, this.#cwd, input).trim();

		const blob = git(['hash-object', '-w', '--stdin'], compose);
		const tree = git(['mktree'], `100644 blob ${blob}\t${COMPOSE_FILE}\n`);
		const parent = this.#fetchHead(git);
		const commit = git(
			['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-F', '-'],
			message,
		);
		this.#pusher.push(this.#cwd, commit, this.#branch);
		return commit;
	}

	/** The current tip of the branch, fetched so it can be the parent; '' if none. */
	#fetchHead(git: (args: readonly string[]) => string): string {
		const remote = git(['ls-remote', '--heads', 'origin', this.#branch]);
		if (remote === '') {
			return '';
		}
		git(['fetch', '--quiet', 'origin', this.#branch]);
		return git(['rev-parse', 'FETCH_HEAD']);
	}
}

const main = (): number => {
	try {
		const sha = parseReleaseSha(process.argv[2]);
		const cwd = process.cwd();
		const commit = new ProductionRelease(
			new GitReleaseSourceAdapter(cwd),
			new ImagetoolsRegistryAdapter(cwd),
			new GitProductionBranchAdapter(
				cwd,
				new GitSshDeployKeyPushAdapter(requireDeployKey(), PRODUCTION_REMOTE),
			),
		).deploy(sha);
		process.stdout.write(
			`production now deploys ${sha} (commit ${commit}); Dokploy picks it up from the push.\n`,
		);
		return 0;
	} catch (error) {
		process.stderr.write(
			`deploy-production: ${error instanceof Error ? error.message : String(error)}\n`,
		);
		return 1;
	}
};

if (isDirectRun(import.meta.url)) {
	process.exitCode = main();
}
