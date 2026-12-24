import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, test } from 'vitest';

// Issue #2927: the real script runs on a throw-away repository with a fake `gh`
// on PATH. It proves the deployed SHA from the run title alone, creates and
// pushes the tag BEFORE the release, publishes every changelog section above
// the highest tag, and does nothing for a second deploy, a rollback or 0.0.0.

const script = fileURLToPath(new URL('./release-tag.ts', import.meta.url));
const scratch: string[] = [];

afterEach(() => {
	for (const dir of scratch.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const git = (cwd: string, args: readonly string[]): string =>
	execFileSync('git', [...args], { cwd, encoding: 'utf8' }).trim();

const write = (root: string, file: string, content: string): void => {
	const full = path.join(root, file);
	mkdirSync(path.dirname(full), { recursive: true });
	writeFileSync(full, content);
};

interface Fixture {
	dir: string;
	sha: string;
	ghArgs: string;
	ghNotes: string;
}

/** A clone whose `production` branch pins the develop commit `sha`. */
const fixture = (input: {
	version?: string;
	changelog?: string;
	tags?: readonly string[];
	older?: boolean;
}): Fixture => {
	const origin = mkdtempSync(path.join(os.tmpdir(), 'release-origin-'));
	const dir = mkdtempSync(path.join(os.tmpdir(), 'release-tag-'));
	scratch.push(origin, dir);
	git(origin, ['init', '--quiet', '--bare']);
	git(dir, ['init', '--quiet', '-b', 'develop']);
	git(dir, ['config', 'user.name', 'Claude']);
	git(dir, ['config', 'user.email', 'noreply@anthropic.com']);
	write(dir, 'README.md', 'base\n');
	if (input.older !== true) {
		write(
			dir,
			'packages/publyapp/package.json',
			`{"name":"publyapp","private":true,"version":"${input.version}"}\n`,
		);
		write(dir, 'packages/publyapp/CHANGELOG.md', input.changelog ?? '');
	}
	git(dir, ['add', '.']);
	git(dir, ['commit', '--quiet', '-m', 'release']);
	const sha = git(dir, ['rev-parse', 'HEAD']);
	write(
		dir,
		'dokploy.yml',
		[
			`image: ghcr.io/publyapp/publyapp-api:${sha}`,
			`image: ghcr.io/publyapp/publyapp-migrate:${sha}`,
			`image: ghcr.io/publyapp/publyapp-front:${sha}`,
		].join('\n'),
	);
	git(dir, ['switch', '--quiet', '-c', 'production']);
	git(dir, ['add', '.']);
	git(dir, ['commit', '--quiet', '-m', 'deploy']);
	git(dir, ['remote', 'add', 'origin', origin]);
	git(dir, ['push', '--quiet', 'origin', 'develop', 'production']);
	git(dir, ['switch', '--quiet', 'develop']);
	for (const tag of input.tags ?? []) {
		git(dir, ['tag', tag, sha]);
	}
	const bin = mkdtempSync(path.join(os.tmpdir(), 'release-bin-'));
	scratch.push(bin);
	const ghArgs = path.join(bin, 'args.txt');
	const ghNotes = path.join(bin, 'notes.md');
	const gh = path.join(bin, 'gh');
	writeFileSync(
		gh,
		[
			'#!/bin/sh',
			'printf "%s\\n" "$@" > "$GH_ARGS_FILE"',
			'if [ "$1" = "release" ] && [ "$2" = "view" ]; then',
			'  if [ "$GH_RELEASE_EXISTS" = "true" ]; then exit 0; else exit 1; fi',
			'fi',
			'while [ "$#" -gt 0 ]; do',
			'  if [ "$1" = "--notes" ]; then printf "%s" "$2" > "$GH_NOTES_FILE"; fi',
			'  shift',
			'done',
			'',
		].join('\n'),
	);
	chmodSync(gh, 0o755);
	return { dir, sha, ghArgs, ghNotes };
};

const run = (item: Fixture, title: string, releaseExists = false) => {
	const result = spawnSync(process.execPath, [script], {
		cwd: item.dir,
		encoding: 'utf8',
		env: {
			...process.env,
			PATH: `${path.dirname(item.ghArgs)}${path.delimiter}${process.env.PATH ?? ''}`,
			GH_ARGS_FILE: item.ghArgs,
			GH_NOTES_FILE: item.ghNotes,
			GH_RELEASE_EXISTS: releaseExists ? 'true' : 'false',
			DEPLOY_TITLE: title,
		},
	});
	const gh = existsSync(item.ghArgs) ? readFileSync(item.ghArgs, 'utf8') : '';
	return {
		status: result.status,
		output: `${result.stdout}${result.stderr}`,
		gh,
	};
};

const ghArgs = (item: Fixture): string =>
	existsSync(item.ghArgs) ? readFileSync(item.ghArgs, 'utf8') : '';

const changelog = (...versions: readonly string[]): string =>
	[
		'# publyapp',
		'',
		...versions.flatMap((version) => [
			`## ${version}`,
			'',
			'### Minor Changes',
			'',
			`- **New** — note ${version}.`,
			'',
		]),
	].join('\n');

test('the first release creates and pushes the tag, then publishes with --verify-tag', () => {
	const item = fixture({ version: '0.1.0', changelog: changelog('0.1.0') });
	const result = run(item, `deploy ${item.sha}`);
	assert.equal(result.status, 0, result.output);
	assert.match(result.output, /v0\.1\.0 released on/);
	assert.equal(git(item.dir, ['tag', '--list', 'v0.1.0']), 'v0.1.0');
	assert.equal(git(item.dir, ['rev-parse', 'v0.1.0^{commit}']), item.sha);
	assert.equal(
		git(item.dir, ['ls-remote', '--tags', 'origin', 'v0.1.0'])
			.split('\n')
			.filter((line) => line !== '').length,
		1,
	);
	assert.match(result.gh, /^release$/m);
	assert.match(result.gh, /^create$/m);
	assert.match(result.gh, /--verify-tag/);
	assert.equal(
		readFileSync(item.ghNotes, 'utf8').trim(),
		['### Minor Changes', '', '- **New** — note 0.1.0.'].join('\n'),
	);
});

test('every section above the highest tag is published, not only the newest', () => {
	const item = fixture({
		version: '0.3.0',
		changelog: changelog('0.3.0', '0.2.0', '0.1.0'),
		tags: ['v0.1.0'],
	});
	assert.equal(run(item, `deploy ${item.sha}`).status, 0);
	const notes = readFileSync(item.ghNotes, 'utf8');
	assert.match(notes, /note 0\.3\.0/);
	assert.match(notes, /note 0\.2\.0/);
	assert.doesNotMatch(notes, /note 0\.1\.0/);
});

test('a second deploy, a rollback, 0.0.0 and an old commit publish nothing', () => {
	// Second deploy: the tag exists and so does its release.
	const second = fixture({
		version: '0.1.0',
		changelog: changelog('0.1.0'),
		tags: ['v0.1.0'],
	});
	const repeated = run(second, `deploy ${second.sha}`, true);
	assert.equal(repeated.status, 0, repeated.output);
	assert.match(repeated.output, /0\.1\.0 is already released/);
	assert.doesNotMatch(repeated.gh, /^create$/m);

	// Rollback: the deployed commit is the 0.1.0 commit, whose changelog cannot
	// yet mention 0.2.0, while a later release already exists.
	const rollback = fixture({
		version: '0.1.0',
		changelog: changelog('0.1.0'),
		tags: ['v0.2.0'],
	});
	const back = run(rollback, `deploy ${rollback.sha}`);
	assert.equal(back.status, 0, back.output);
	assert.match(back.output, /0\.1\.0 is not above v0\.2\.0: a rollback/);
	assert.equal(ghArgs(rollback), '');

	const placeholder = fixture({
		version: '0.0.0',
		changelog: changelog('0.1.0'),
	});
	assert.equal(run(placeholder, `deploy ${placeholder.sha}`).status, 0);
	assert.equal(ghArgs(placeholder), '');

	// A commit older than this PR has no packages/publyapp at all.
	const older = fixture({ older: true });
	const old = run(older, `deploy ${older.sha}`);
	assert.equal(old.status, 0, old.output);
	assert.match(old.output, /nothing to release/);
	assert.equal(ghArgs(older), '');
});

test('a tag pushed without its release is completed on a rerun', () => {
	const item = fixture({
		version: '0.1.0',
		changelog: changelog('0.1.0'),
		tags: ['v0.1.0'],
	});
	const result = run(item, `deploy ${item.sha}`);
	assert.equal(result.status, 0, result.output);
	assert.match(result.output, /v0\.1\.0 release created on/);
	assert.match(result.gh, /^release$/m);
	assert.match(result.gh, /^create$/m);
	assert.match(result.gh, /--verify-tag/);
	assert.equal(git(item.dir, ['rev-parse', 'v0.1.0^{commit}']), item.sha);
	assert.equal(
		readFileSync(item.ghNotes, 'utf8').trim(),
		['### Minor Changes', '', '- **New** — note 0.1.0.'].join('\n'),
	);
});

test('a run whose title proves no SHA fails instead of using head_sha', () => {
	const item = fixture({ version: '0.1.0', changelog: changelog('0.1.0') });
	const result = run(item, '');
	assert.equal(result.status, 1);
	assert.match(result.output, /Cannot prove the deployed SHA/);
	assert.equal(ghArgs(item), '');
});

test('a production branch that pins another SHA is refused', () => {
	const item = fixture({
		version: '0.1.0',
		changelog: changelog('0.1.0'),
		tags: [],
	});
	const other = 'a'.repeat(40);
	assert.equal(run(item, `deploy ${other}`).status, 1);
});

test('a version with no changelog section fails instead of publishing empty notes', () => {
	const item = fixture({ version: '0.1.0', changelog: '# publyapp\n' });
	const result = run(item, `deploy ${item.sha}`);
	assert.equal(result.status, 1);
	assert.match(result.output, /has no "## 0\.1\.0" section/);
});
