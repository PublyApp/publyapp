import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, test } from 'vitest';

import {
	announcesChange,
	decideCheck,
	isReleaseNote,
	isShippedPath,
	NO_CHANGESET_LABEL,
} from './changeset-check.ts';

// Issue #2927: the release-note check diffs the PR against its own first parent,
// refuses a note that does not name publyapp, and still excludes tests,
// generated files and docs. The CLI tests run the REAL script against
// throw-away git repositories, so the exit code is the evidence.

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

/** A repository with a base commit and a PR commit adding `files`. */
const prWith = (
	files: Record<string, string>,
	baseFiles: Record<string, string> = {},
): string => {
	const dir = mkdtempSync(path.join(os.tmpdir(), 'changeset-check-'));
	scratch.push(dir);
	git(dir, ['init', '--quiet']);
	writeFileSync(path.join(dir, 'README.md'), 'base\n');
	for (const [file, content] of Object.entries(baseFiles)) {
		const full = path.join(dir, file);
		mkdirSync(path.dirname(full), { recursive: true });
		writeFileSync(full, content);
	}
	commit(dir, 'base');
	for (const [file, content] of Object.entries(files)) {
		const full = path.join(dir, file);
		mkdirSync(path.dirname(full), { recursive: true });
		writeFileSync(full, content);
	}
	commit(dir, 'pr');
	return dir;
};

const NOTE = "---\n'publyapp': minor\n---\n\n**New** — A post.\n";

const runScript = (env: NodeJS.ProcessEnv, cwd: string) => {
	const result = spawnSync(process.execPath, [script], {
		cwd,
		encoding: 'utf8',
		env: { ...process.env, ...env },
	});
	return { status: result.status, output: `${result.stdout}${result.stderr}` };
};

const prEnv = (
	title: string,
	labels = '[]',
	headRef = 'feat/2927-releases',
	headRepo = 'PublyApp/publyapp',
): NodeJS.ProcessEnv => ({
	EVENT_NAME: 'pull_request',
	PR_TITLE: title,
	PR_HEAD_REF: headRef,
	PR_HEAD_REPO: headRepo,
	GITHUB_REPOSITORY: 'PublyApp/publyapp',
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

test('shipped code is source only, and includes the front server and public files', () => {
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
	assert.equal(isShippedPath('apps/front/server.ts'), true);
	assert.equal(isShippedPath('apps/front/public/robots.txt'), true);
	assert.equal(isShippedPath('packages/shared-ts/src/lib/logger.ts'), true);
	assert.equal(isShippedPath('packages/scripts-ts/src/dev.ts'), false);
	assert.equal(isShippedPath('packages/client-ts/src/api.ts'), false);
	assert.equal(isShippedPath('docs/guides/releases.md'), false);
});

test('a note names exactly publyapp at patch, minor or major', () => {
	assert.equal(isReleaseNote(NOTE), true);
	for (const level of ['patch', 'major']) {
		assert.equal(
			isReleaseNote(`---\n'publyapp': ${level}\n---\n\n**New** — a note.\n`),
			true,
		);
	}
	assert.equal(isReleaseNote("---\n'publyapp': minor\n---\n"), false);
	assert.equal(isReleaseNote('**New** — no front matter\n'), false);
	assert.equal(isReleaseNote("---\n'front': minor\n---\n"), false);
	assert.equal(
		isReleaseNote("---\n'publyapp': minor\n'@org/shared-ts': minor\n---\n"),
		false,
	);
	assert.equal(isReleaseNote("---\n'publyapp': preminor\n---\n"), false);
	assert.equal(isReleaseNote("---\n'publyapp': 1\n---\n"), false);
	assert.equal(isReleaseNote('---\n- publyapp\n---\n'), false);
});

test('the merge queue and the exact release PR pass; a fork or lookalike does not', () => {
	const base = {
		title: 'feat: a new post screen',
		headRef: 'feat/2927-releases',
		headRepo: 'PublyApp/publyapp',
		repository: 'PublyApp/publyapp',
		labels: [],
		changedFiles: ['apps/api/Program.cs'],
		notes: [],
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
	// Same branch name in a fork still needs a note.
	assert.notEqual(
		decideCheck({
			eventName: 'pull_request',
			...base,
			headRef: 'changeset-release/develop',
			headRepo: 'someone/publyapp',
		}),
		null,
	);
	// Same repository, another branch.
	assert.notEqual(
		decideCheck({
			eventName: 'pull_request',
			...base,
			headRef: 'changeset-release/main',
		}),
		null,
	);
});

test('no-changeset and a docs-only PR pass; shipped code without a note fails', () => {
	const base = {
		eventName: 'pull_request',
		title: 'feat: a new post screen',
		headRef: 'feat/2927-releases',
		headRepo: 'PublyApp/publyapp',
		repository: 'PublyApp/publyapp',
		changedFiles: ['apps/front/src/routes/posts.tsx'],
		notes: [],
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

test('an added note that names another package fails with its own message', () => {
	const base = {
		eventName: 'pull_request',
		title: 'fix: a crash',
		headRef: 'fix/2927-crash',
		headRepo: 'PublyApp/publyapp',
		repository: 'PublyApp/publyapp',
		labels: [],
		changedFiles: ['apps/api/Program.cs'],
	};
	const invalid = decideCheck({
		...base,
		notes: ["---\n'front': minor\n---\n"],
	});
	assert.notEqual(invalid, null);
	assert.match(invalid ?? '', /must be one line/);
	assert.equal(decideCheck({ ...base, notes: [NOTE] }), null);
});

test('the real script passes with a valid note and fails without it', () => {
	const withNote = prWith({
		'apps/api/Modules/Posts/Handlers/Create.cs': 'change\n',
		'.changeset/first-post.md': NOTE,
	});
	assert.equal(runScript(prEnv('feat: add a post'), withNote).status, 0);

	const withoutNote = prWith({
		'apps/api/Modules/Posts/Handlers/Create.cs': 'change\n',
	});
	const failed = runScript(prEnv('feat: add a post'), withoutNote);
	assert.equal(failed.status, 1, failed.output);
	assert.match(failed.output, /pnpm changeset/);
});

test('every added or modified note is valid, whatever the title or the label', () => {
	const base = {
		eventName: 'pull_request',
		title: 'feat: a new post screen',
		headRef: 'feat/2927-releases',
		headRepo: 'PublyApp/publyapp',
		repository: 'PublyApp/publyapp',
		labels: [],
		changedFiles: ['apps/api/Program.cs'],
	};
	const broken = "---\n'front': minor\n---\n\n**New** — a note.\n";
	const empty = "---\n'publyapp': minor\n---\n";
	for (const notes of [[NOTE, broken], [empty]]) {
		assert.match(
			decideCheck({ ...base, notes }) ?? '',
			/must be one line/,
			'a broken or empty note must fail even next to a good one',
		);
	}
	assert.match(
		decideCheck({ ...base, title: 'refactor: tidy', notes: [broken] }) ?? '',
		/must be one line/,
	);
	assert.match(
		decideCheck({
			...base,
			title: 'docs: guide',
			labels: [NO_CHANGESET_LABEL],
			notes: [broken],
		}) ?? '',
		/must be one line/,
		'an exempt title or label never hides a broken note',
	);
	assert.equal(decideCheck({ ...base, notes: [NOTE] }), null);
});

test('the real script refuses an invalid note and a README-only "note"', () => {
	const wrongPackage = prWith({
		'apps/api/Modules/Posts/Handlers/Create.cs': 'change\n',
		'.changeset/first-post.md': "---\n'front': minor\n---\n",
	});
	const invalid = runScript(prEnv('fix: a crash'), wrongPackage);
	assert.equal(invalid.status, 1, invalid.output);
	assert.match(invalid.output, /must be one line/);

	const readmeOnly = prWith({
		'apps/api/Modules/Posts/Handlers/Create.cs': 'change\n',
		'.changeset/README.md': 'docs\n',
	});
	assert.equal(runScript(prEnv('fix: a crash'), readmeOnly).status, 1);
});

test('the real script validates an edited note and refuses an empty one', () => {
	const edited = prWith(
		{ '.changeset/posts.md': "---\n'publyapp': minor\n---\n" },
		{ '.changeset/posts.md': NOTE },
	);
	const result = runScript(prEnv('refactor: tidy'), edited);
	assert.equal(result.status, 1, result.output);
	assert.match(result.output, /must be one line/);

	const empty = prWith({
		'.changeset/posts.md': "---\n'publyapp': minor\n---\n",
	});
	assert.equal(runScript(prEnv('docs: guide'), empty).status, 1);
});

test('the real script exempts the label and the release PR, never a fork', () => {
	const labelled = prWith({
		'apps/api/Modules/Posts/Handlers/Create.cs': 'change\n',
	});
	assert.equal(
		runScript(prEnv('fix: a crash', '["no-changeset"]'), labelled).status,
		0,
	);

	const release = prWith({
		'apps/api/Modules/Posts/Handlers/Create.cs': 'change\n',
	});
	assert.equal(
		runScript(
			prEnv('feat: a change', '[]', 'changeset-release/develop'),
			release,
		).status,
		0,
	);
	assert.equal(
		runScript(
			prEnv(
				'feat: a change',
				'[]',
				'changeset-release/develop',
				'someone/publyapp',
			),
			release,
		).status,
		1,
	);
});

test('a merge group run passes without touching git', () => {
	const result = runScript(
		{
			EVENT_NAME: 'merge_group',
			PR_TITLE: '',
			PR_HEAD_REF: '',
			PR_HEAD_REPO: '',
			PR_LABELS: 'null',
		},
		process.cwd(),
	);
	assert.equal(result.status, 0, result.output);
});
