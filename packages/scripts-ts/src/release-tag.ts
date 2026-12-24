import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { isDirectRun } from './is-direct-run.ts';
import { isRecord } from './json-value.ts';

// After "deploy production" succeeds, tag the version that shipped and publish its
// CHANGELOG section (issue #2927). The SHA is proven from the run title and the
// production branch; text goes through argv or a notes file, never a shell string.

const FULL_SHA = /^[0-9a-f]{40}$/i;
const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;
/** `run-name: deploy <sha>` in deploy-production.yml. */
const DEPLOY_TITLE = /^deploy\s+([0-9a-f]{40})$/i;
/** A release image pinned to a commit, e.g. `ghcr.io/...-api:<sha>`. */
const PINNED_TAG = /:([0-9a-f]{40})(?:\s|$)/gim;
const REFSPEC = '+refs/heads/production:refs/remotes/origin/production';

export type Semver = readonly [major: number, minor: number, patch: number];
export interface DeployRun {
	readonly displayTitle: string;
	readonly event: string;
	readonly headSha: string;
}

const parseVersion = (value: string): Semver | null => {
	const match = VERSION.exec(value);
	if (match === null) {
		return null;
	}
	return [Number(match[1]), Number(match[2]), Number(match[3])];
};

const compare = (left: Semver, right: Semver): number =>
	left[0] - right[0] || left[1] - right[1] || left[2] - right[2];

/** The SHA this run deployed; a manual dispatch must show its input in the title. */
export const deployedShaOf = (run: DeployRun): string => {
	const match = DEPLOY_TITLE.exec(run.displayTitle.trim());
	if (match !== null) {
		return match[1];
	}
	if (run.event === 'workflow_run' && FULL_SHA.test(run.headSha)) {
		return run.headSha;
	}
	throw new Error(
		`Cannot prove the deployed SHA from "${run.displayTitle}" (${run.event}).`,
	);
};

export const readPinnedReleaseSha = (compose: string): string | null => {
	const found = new Set(
		[...compose.matchAll(PINNED_TAG)].map((match) => match[1].toLowerCase()),
	);
	return found.size === 1 ? [...found][0] : null;
};

export const parseAppVersion = (packageJson: string): string => {
	const parsed: unknown = JSON.parse(packageJson);
	if (!isRecord(parsed) || typeof parsed.version !== 'string') {
		throw new Error('The root package.json has no string version.');
	}
	return parsed.version;
};

/** The `## <version>` section, heading excluded, stopped by the next heading. */
export const findChangelogSection = (
	changelog: string,
	version: string,
): string | null => {
	const lines = changelog.split(/\r?\n/);
	const start = lines.findIndex((line) => line.trim() === `## ${version}`);
	if (start === -1) {
		return null;
	}
	let end = start + 1;
	while (end < lines.length && !lines[end].startsWith('## ')) {
		end += 1;
	}
	const notes = lines
		.slice(start + 1, end)
		.join('\n')
		.trim();
	return notes === '' ? null : notes;
};

/** Highest `vX.Y.Z` tag, or null when the repository has none. */
export const highestTaggedVersion = (
	tags: readonly string[],
): Semver | null => {
	let highest: Semver | null = null;
	for (const tag of tags) {
		const version = tag.startsWith('v') ? parseVersion(tag.slice(1)) : null;
		if (
			version !== null &&
			(highest === null || compare(version, highest) > 0)
		) {
			highest = version;
		}
	}
	return highest;
};

/**
 * A plan when the deployed version is above every tag; `null` for 0.0.0, an
 * existing tag or a rollback. A missing changelog section fails the job.
 */
export const decideRelease = (input: {
	readonly version: string;
	readonly changelog: () => string;
	readonly tags: readonly string[];
}): { readonly tag: string; readonly notes: string } | null => {
	const version = parseVersion(input.version);
	if (version === null) {
		throw new Error(
			`The deployed package.json version "${input.version}" is not 0.x.y.`,
		);
	}
	if (input.version === '0.0.0' || input.tags.includes(`v${input.version}`)) {
		return null;
	}
	const highest = highestTaggedVersion(input.tags);
	if (highest !== null && compare(version, highest) <= 0) {
		return null;
	}
	const notes = findChangelogSection(input.changelog(), input.version);
	if (notes === null) {
		throw new Error(
			`CHANGELOG.md has no "## ${input.version}" section at the deployed commit.`,
		);
	}
	return { tag: `v${input.version}`, notes };
};

/** One command surface; tests replace it with a fake. */
export interface ReleaseCommands {
	readonly deployRun: () => DeployRun;
	readonly productionPin: () => string | null;
	readonly fileAt: (sha: string, file: string) => string;
	readonly tags: () => readonly string[];
	readonly publishRelease: (tag: string, sha: string, notes: string) => void;
}

export const runRelease = (
	commands: ReleaseCommands,
	write: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
): number => {
	const sha = deployedShaOf(commands.deployRun());
	if (commands.productionPin() !== sha) {
		throw new Error(
			`origin/production does not pin ${sha} in its dokploy.yml.`,
		);
	}
	const version = parseAppVersion(commands.fileAt(sha, 'package.json'));
	const plan = decideRelease({
		version,
		changelog: () => commands.fileAt(sha, 'CHANGELOG.md'),
		tags: commands.tags(),
	});
	if (plan === null) {
		write(
			`${version} is already released, a rollback, or 0.0.0: nothing to release.`,
		);
		return 0;
	}
	commands.publishRelease(plan.tag, sha, plan.notes);
	write(`${plan.tag} released on ${sha}.`);
	return 0;
};

const command = (name: string, args: readonly string[]): string =>
	execFileSync(name, [...args], {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	});
const git = (args: readonly string[]): string => command('git', args);
const gh = (args: readonly string[]): string => command('gh', args);

/** The release SHA pinned by the tip of origin/production, or null. */
const productionPin = (): string | null => {
	git(['fetch', '--quiet', 'origin', REFSPEC]);
	return readPinnedReleaseSha(git(['show', 'origin/production:dokploy.yml']));
};

const remoteTags = (): readonly string[] =>
	git(['ls-remote', '--tags', '--refs', 'origin'])
		.split('\n')
		.map((line) => line.replace(/^.*\trefs\/tags\//, ''))
		.filter((tag) => tag !== '');

const publishRelease = (tag: string, sha: string, notes: string): void => {
	const dir = mkdtempSync(path.join(os.tmpdir(), 'publyapp-release-'));
	try {
		const notesPath = path.join(dir, 'notes.md');
		writeFileSync(notesPath, `${notes}\n`);
		gh([
			'release',
			'create',
			tag,
			'--target',
			sha,
			'--title',
			tag,
			'--notes-file',
			notesPath,
		]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
};

const commands: ReleaseCommands = {
	deployRun: () => ({
		displayTitle: process.env.DEPLOY_TITLE ?? '',
		event: process.env.DEPLOY_EVENT ?? '',
		headSha: process.env.DEPLOY_HEAD_SHA ?? '',
	}),
	productionPin,
	fileAt: (sha, file) => git(['show', `${sha}:${file}`]),
	tags: remoteTags,
	publishRelease,
};

const main = (): number => {
	try {
		return runRelease(commands);
	} catch (error) {
		process.stderr.write(
			`release-tag: ${error instanceof Error ? error.message : String(error)}\n`,
		);
		return 1;
	}
};

if (isDirectRun(import.meta.url)) {
	process.exitCode = main();
}
