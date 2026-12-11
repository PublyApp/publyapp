import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, test } from 'vitest';

import {
	GitProductionBranchAdapter,
	GitSshDeployKeyPushAdapter,
	sshCommand,
	GitReleaseSourceAdapter,
	ProductionRelease,
	type IProductionBranch,
	type IReleaseImageRegistry,
	type IReleaseSource,
} from './deploy-production.ts';
import {
	parseReleaseSha,
	pinReleaseTag,
	releaseImageRefs,
} from './production-release-policy.ts';

// Issue #2821. The policy and the service are pure (memory adapters); the git
// adapters run against throw-away repositories with a bare `origin`, because
// the branch they write is what Dokploy deploys.

const SHA = 'a'.repeat(40);
const COMPOSE = [
	'services:',
	'  api:',
	'    image: ghcr.io/publyapp/publyapp/api:${RELEASE_TAG}',
	'  front:',
	'    image: ghcr.io/publyapp/publyapp/front:${RELEASE_TAG} # immutable',
	'',
].join('\n');

test('parseReleaseSha takes a full SHA and refuses anything else', () => {
	assert.equal(parseReleaseSha(` ${SHA.toUpperCase()} `), SHA);
	assert.throws(() => parseReleaseSha('abc1234'), /full 40-character/);
	assert.throws(() => parseReleaseSha('develop'), /full 40-character/);
	assert.throws(() => parseReleaseSha(undefined), /full 40-character/);
});

test('pinReleaseTag writes the SHA in every image and leaves no tag variable', () => {
	const pinned = pinReleaseTag(COMPOSE, SHA);
	assert.match(pinned, new RegExp(`api:${SHA}\\n`));
	assert.match(pinned, new RegExp(`front:${SHA} # immutable`));
	assert.doesNotMatch(pinned, /RELEASE_TAG/);
});

test('pinReleaseTag refuses a file that is not tied to the release', () => {
	assert.throws(() => pinReleaseTag('image: x:latest\n', SHA), /has no/);
	assert.throws(
		() => pinReleaseTag(`${COMPOSE}  migrate: x:$RELEASE_TAG\n`, SHA),
		/still names RELEASE_TAG/,
	);
});

test('releaseImageRefs names the three published images', () => {
	assert.deepEqual(releaseImageRefs(SHA), [
		`ghcr.io/publyapp/publyapp/api:${SHA}`,
		`ghcr.io/publyapp/publyapp/migrate:${SHA}`,
		`ghcr.io/publyapp/publyapp/front:${SHA}`,
	]);
});

const memorySource = (onDevelop: boolean): IReleaseSource => ({
	isOnDevelop: () => onDevelop,
	readCompose: () => COMPOSE,
});

const memoryRegistry = (images: readonly string[]): IReleaseImageRegistry => ({
	has: (imageRef) => images.includes(imageRef),
});

const memoryBranch = (): IProductionBranch & { written: string[] } => {
	const written: string[] = [];
	return {
		written,
		publish: (compose) => {
			written.push(compose);
			return 'c'.repeat(40);
		},
	};
};

test('a develop commit with its three images is published, pinned', () => {
	const branch = memoryBranch();
	const release = new ProductionRelease(
		memorySource(true),
		memoryRegistry(releaseImageRefs(SHA)),
		branch,
	);
	assert.equal(release.deploy(SHA), 'c'.repeat(40));
	assert.deepEqual(branch.written, [pinReleaseTag(COMPOSE, SHA)]);
});

test('a commit off develop or without its images is never published', () => {
	const branch = memoryBranch();
	const offDevelop = new ProductionRelease(
		memorySource(false),
		memoryRegistry(releaseImageRefs(SHA)),
		branch,
	);
	assert.throws(() => offDevelop.deploy(SHA), /not on develop/);

	const noFront = new ProductionRelease(
		memorySource(true),
		memoryRegistry(releaseImageRefs(SHA).slice(0, 2)),
		branch,
	);
	assert.throws(() => noFront.deploy(SHA), /no image for .*front:/);
	assert.deepEqual(branch.written, []);
});

const scratch: string[] = [];
afterEach(() => {
	for (const dir of scratch.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const git = (cwd: string, args: string[]): string =>
	execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

/** A bare origin with one develop commit, and a clone of it. */
interface DevelopFixture {
	clone: string;
	origin: string;
	sha: string;
}

const cloneWithDevelop = (): DevelopFixture => {
	const root = mkdtempSync(path.join(os.tmpdir(), 'deploy-production-'));
	scratch.push(root);
	const origin = path.join(root, 'origin.git');
	const clone = path.join(root, 'clone');
	git(root, ['init', '--quiet', '--bare', '--initial-branch=develop', origin]);
	git(root, ['clone', '--quiet', origin, clone]);
	for (const [key, value] of [
		['user.name', 'Claude'],
		['user.email', 'noreply@anthropic.com'],
		['core.hooksPath', '/dev/null'],
	] as const) {
		git(clone, ['config', key, value]);
	}
	writeFileSync(path.join(clone, 'dokploy.yml'), COMPOSE);
	writeFileSync(path.join(clone, 'README.md'), 'not deployed\n');
	git(clone, ['add', '.']);
	git(clone, ['commit', '--quiet', '-m', 'develop']);
	git(clone, ['push', '--quiet', 'origin', 'HEAD:develop']);
	git(clone, ['fetch', '--quiet', 'origin']);
	return { clone, origin, sha: git(clone, ['rev-parse', 'HEAD']) };
};

test('the git source reads develop and tells develop commits apart', () => {
	const { clone, sha } = cloneWithDevelop();
	const source = new GitReleaseSourceAdapter(clone);
	assert.equal(source.isOnDevelop(sha), true);
	assert.equal(source.readCompose(sha), COMPOSE);

	git(clone, ['commit', '--quiet', '--allow-empty', '-m', 'local only']);
	assert.equal(source.isOnDevelop(git(clone, ['rev-parse', 'HEAD'])), false);
});

test('the production branch holds only the pinned file, one commit per release', () => {
	const { clone, origin, sha } = cloneWithDevelop();
	const branch = new GitProductionBranchAdapter(clone);

	const first = branch.publish(pinReleaseTag(COMPOSE, sha), `deploy ${sha}\n`);
	const second = branch.publish(pinReleaseTag(COMPOSE, SHA), `deploy ${SHA}\n`);

	assert.equal(git(origin, ['rev-parse', 'production']), second);
	assert.equal(git(origin, ['rev-parse', `${second}^`]), first);
	assert.equal(git(origin, ['ls-tree', '--name-only', second]), 'dokploy.yml');
	assert.equal(
		git(origin, ['show', `${second}:dokploy.yml`]),
		pinReleaseTag(COMPOSE, SHA).trim(),
	);
	assert.equal(
		git(origin, ['log', '-1', '--format=%s', first]),
		`deploy ${sha}`,
	);
});

test('the ssh push writes the branch, then removes the key it wrote', () => {
	const { clone, origin, sha } = cloneWithDevelop();
	const keysBefore = readdirSync(os.tmpdir()).filter((n) =>
		n.startsWith('deploy-key-'),
	);
	// A local path remote ignores GIT_SSH_COMMAND, so no network is involved.
	const branch = new GitProductionBranchAdapter(
		clone,
		new GitSshDeployKeyPushAdapter('not-a-real-key', origin),
	);
	const commit = branch.publish(pinReleaseTag(COMPOSE, sha), `deploy ${sha}\n`);
	assert.equal(git(origin, ['rev-parse', 'production']), commit);
	assert.deepEqual(
		readdirSync(os.tmpdir()).filter((n) => n.startsWith('deploy-key-')),
		keysBefore,
	);
});

test('the ssh command pins the key, the host key and strict checking', () => {
	const cmd = sshCommand('/k/key', '/k/known_hosts');
	assert.match(cmd, /-i \/k\/key /);
	assert.match(cmd, /IdentitiesOnly=yes/);
	assert.match(cmd, /StrictHostKeyChecking=yes/);
	assert.match(cmd, /UserKnownHostsFile=\/k\/known_hosts/);
});
