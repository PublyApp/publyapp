import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, test } from 'vitest';

import {
	announcesChange,
	decideCheck,
	hasAddedNote,
	isShippedPath,
	NO_CHANGESET_LABEL,
} from './changeset-check.ts';

// Issue #2927: the release-note check must fire on a README-only "note", on a
// test-only change, on a generated file, on a docs PR, and on a merge queue
// run without a title. These tests run the REAL script against throw-away git
// repositories, so the exit code is the evidence, not a comment.

const script = fileURLToPath(new URL('./changeset-check.ts', import.meta.url));
const scratch: string[] = [];

afterEach(() => {
	for (const dir of scratch.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

const git = (cwd: string, args: readonly string[]): string =>
	execFileSync('git', [...args], { cwd, encoding: 'utf8' }).trim();

const commit = (cwd: string, message: string): string => {
	git(cwd, ['add', '.']);
	git(cwd, [
		'-c',
		'user.name=Claude',
		'-c',
		'user.email=noreply@anthropic.com',
		'commit',
		'--quiet',
		'-m',
		message,
	]);
	return git(cwd, ['rev-parse', 'HEAD']);
};

interface PrFixture {
	dir: string;
	base: string;
	head: string;
}

/** A repository with a base commit and a PR commit adding `files`. */
const prWith = (files: readonly string[]): PrFixture => {
	const dir = mkdtempSync(path.join(os.tmpdir(), 'changeset-check-'));
	scratch.push(dir);
	git(dir, ['init', '--quiet']);
	writeFileSync(path.join(dir, 'README.md'), 'base\n');
	const base = commit(dir, 'base');
	for (const file of files) {
		const full = path.join(dir, file);
		mkdirSync(path.dirname(full), { recursive: true });
		writeFileSync(full, 'change\n');
	}
	const head = commit(dir, 'pr');
	return { dir, base, head };
};

const runScript = (env: NodeJS.ProcessEnv, cwd = process.cwd()) => {
	const result = spawnSync(process.execPath, [script], {
		cwd,
		encoding: 'utf8',
		env: { ...process.env, ...env },
	});
	return {
		status: result.status,
		output: `${result.stdout}${result.stderr}`,
	};
};

const prEnv = (
	fixture: PrFixture,
	title: string,
	labels = '[]',
): NodeJS.ProcessEnv => ({
	EVENT_NAME: 'pull_request',
	PR_TITLE: title,
	PR_HEAD_REF: 'feat/2927-releases',
	PR_BASE_SHA: fixture.base,
	PR_LABELS: labels,
});

test('a feat, fix or perf title, or any title with "!", announces a change', () => {
	for (const title of [
		'feat: posts',
		'fix(api): cause',
		'perf: list',
		'refactor!: drop x',
	]) {
		assert.equal(announcesChange(title), true, title);
	}
	for (const title of [
		'chore: release PublyApp',
		'docs: releases guide',
		'test: more',
	]) {
		assert.equal(announcesChange(title), false, title);
	}
	assert.equal(announcesChange('chore: bump!'), true);
});

test('shipped code is source only: tests and generated files are excluded', () => {
	assert.equal(
		isShippedPath('apps/api/Modules/Posts/Handlers/Create.cs'),
		true,
	);
	assert.equal(isShippedPath('apps/api/Tests/Auth/Login.Spec.cs'), false);
	assert.equal(
		isShippedPath('apps/api/Modules/Posts/PostService.Spec.cs'),
		false,
	);
	assert.equal(isShippedPath('apps/api/openapi.json'), false);
	assert.equal(isShippedPath('apps/front/src/routes/index.tsx'), true);
	assert.equal(isShippedPath('apps/front/src/routeTree.gen.ts'), false);
	assert.equal(isShippedPath('apps/front/src/components/a.test.tsx'), false);
	assert.equal(isShippedPath('packages/shared-ts/src/lib/logger.ts'), true);
	assert.equal(isShippedPath('packages/scripts-ts/src/dev.ts'), false);
	assert.equal(isShippedPath('packages/client-ts/src/api.ts'), false);
	assert.equal(isShippedPath('docs/guides/releases.md'), false);
});

test('a note is an added Markdown file, never the README', () => {
	assert.equal(hasAddedNote(['.changeset/first-release.md']), true);
	assert.equal(hasAddedNote(['.changeset/README.md']), false);
	assert.equal(
		hasAddedNote(['.changeset/README.md', '.changeset/v0-1-0.md']),
		true,
	);
	assert.equal(hasAddedNote(['.changeset/nested/note.md']), false);
});

test('the merge queue and the release branch pass without a title', () => {
	const base = {
		title: '',
		headRef: '',
		labels: [],
		changedFiles: ['apps/api/Program.cs'],
		addedFiles: [],
	};
	assert.equal(decideCheck({ eventName: 'merge_group', ...base }), null);
	assert.equal(
		decideCheck({
			eventName: 'pull_request',
			...base,
			headRef: 'changeset-release/develop',
		}),
		null,
	);
});

test('no-changeset and a docs-only PR pass; shipped code without a note fails', () => {
	const base = {
		eventName: 'pull_request',
		title: 'feat: a new post screen',
		headRef: 'feat/2927-releases',
		changedFiles: ['apps/front/src/routes/posts.tsx'],
		addedFiles: [],
	};
	assert.equal(decideCheck({ ...base, labels: [NO_CHANGESET_LABEL] }), null);

	assert.equal(
		decideCheck({
			...base,
			labels: [],
			changedFiles: ['docs/guides/releases.md'],
		}),
		null,
	);

	const missing = decideCheck({ ...base, labels: [] });
	assert.notEqual(missing, null);
	assert.match(missing ?? '', /pnpm changeset/);
	assert.match(missing ?? '', /no-changeset/);
});

test('the real script passes with an added note and fails without it', () => {
	const withNote = prWith([
		'apps/api/Modules/Posts/Handlers/Create.cs',
		'.changeset/first-release.md',
	]);
	const passed = runScript(prEnv(withNote, 'feat: add a post'), withNote.dir);
	assert.equal(passed.status, 0, passed.output);

	const withoutNote = prWith(['apps/api/Modules/Posts/Handlers/Create.cs']);
	const failed = runScript(
		prEnv(withoutNote, 'feat: add a post'),
		withoutNote.dir,
	);
	assert.equal(failed.status, 1, failed.output);
	assert.match(failed.output, /pnpm changeset/);
});

test('the real script passes a README-only note as missing, and exempts the label', () => {
	const readmeOnly = prWith([
		'apps/api/Modules/Posts/Handlers/Create.cs',
		'.changeset/README.md',
	]);
	const failed = runScript(prEnv(readmeOnly, 'fix: a crash'), readmeOnly.dir);
	assert.equal(failed.status, 1, failed.output);

	const labelled = prWith(['apps/api/Modules/Posts/Handlers/Create.cs']);
	assert.equal(
		runScript(prEnv(labelled, 'fix: a crash', '["no-changeset"]'), labelled.dir)
			.status,
		0,
	);
});

test('a merge group run has no base SHA and still passes', () => {
	const result = runScript({
		EVENT_NAME: 'merge_group',
		PR_TITLE: '',
		PR_HEAD_REF: '',
		PR_BASE_SHA: '',
		PR_LABELS: 'null',
	});
	assert.equal(result.status, 0, result.output);
});
