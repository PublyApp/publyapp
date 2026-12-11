import { spawnSync } from 'node:child_process';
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
): CommandResult => {
	const result = spawnSync(command, [...args], {
		cwd,
		input,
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
): string => {
	const result = run(command, args, cwd, input);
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

/**
 * Adapter: the `production` branch of `origin`. It holds one file, the pinned
 * compose file; each release is a new commit on top of the last, so the branch
 * history is the deploy log. Plumbing only: the checkout is never touched, and
 * a push that is not a fast-forward is refused by git rather than forced.
 */
export class GitProductionBranchAdapter implements IProductionBranch {
	readonly #cwd: string;
	readonly #branch: string;

	constructor(cwd: string, branch = 'production') {
		this.#cwd = cwd;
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
		git(['push', 'origin', `${commit}:refs/heads/${this.#branch}`]);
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
			new GitProductionBranchAdapter(cwd),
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
