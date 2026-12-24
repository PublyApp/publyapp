import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { test } from 'vitest';

import {
	buildIsAllowed,
	emailOf,
	findViolations,
	parseAllowList,
} from './commit-identity-policy.ts';
import { repoRoot } from './repo-root.ts';

// Issue #2811. The policy tests are pure. The CLI tests run the REAL script
// against throw-away git repositories: a fixture commit by `x@x` must fail, an
// allowed identity must pass, and the exit codes are the contract the hook and
// the CI step rely on (0 clean, 3 refused, 2 broken check).

const here = path.dirname(fileURLToPath(import.meta.url));
const scriptPath = path.join(here, 'check-commit-identities.ts');
const OWNER = 'radandevist@gmail.com';
const DEPENDABOT = '49699333+dependabot[bot]@users.noreply.github.com';
const RELEASE_BOT = '41898282+github-actions[bot]@users.noreply.github.com';

const isAllowed = buildIsAllowed([
	{ match: OWNER, reason: 'owner' },
	{ match: '*@users.noreply.github.com', reason: 'pattern' },
]);

test('emailOf reads the single <...> or falls back on the text', () => {
	assert.equal(emailOf('x <x@x>'), 'x@x');
	assert.equal(emailOf('A B <a@b.c> 1700000000 +0000'), 'a@b.c');
	assert.equal(emailOf('  bare@mail.com '), 'bare@mail.com');
	assert.equal(emailOf('nobody <>'), '');
});

test('an identity with two <...> has no e-mail and is refused', () => {
	assert.equal(emailOf('x <x@x> <noreply@anthropic.com>'), '');
	assert.equal(isAllowed('x <x@x> <radandevist@gmail.com>'), false);
	assert.equal(isAllowed('x <radandevist@gmail.com> <x@x>'), false);
});

test('matching is case-insensitive and whole-e-mail', () => {
	assert.equal(isAllowed('Radan <RadanDevist@Gmail.COM>'), true);
	assert.equal(isAllowed('x <x@radandevist@gmail.com.evil.io>'), false);
	assert.equal(isAllowed('x <xradandevist@gmail.com>'), false);
});

test('a pattern entry matches with its wildcard only', () => {
	assert.equal(isAllowed(`dependabot <${DEPENDABOT}>`), true);
	assert.equal(isAllowed('a <a@usersXnoreply.github.com>'), false);
});

test('an empty e-mail is never allowed', () => {
	assert.equal(isAllowed('nobody <>'), false);
	assert.equal(isAllowed(''), false);
});

test('findViolations names the field of each refused identity', () => {
	const violations = findViolations(
		[
			{
				label: 'abc1234',
				author: 'x@x',
				committer: OWNER,
				coAuthors: ['Bot <bot@evil.io>', `Me <${OWNER}>`],
			},
			{ label: 'def5678', author: OWNER, committer: 'y@y', coAuthors: [] },
		],
		isAllowed,
	);

	assert.deepEqual(
		violations.map((v) => `${v.label}:${v.field}:${v.identity}`),
		[
			'abc1234:author:x@x',
			'abc1234:co-author:Bot <bot@evil.io>',
			'def5678:committer:y@y',
		],
	);
});

test('parseAllowList rejects a malformed list instead of allowing', () => {
	assert.throws(() => parseAllowList({}), /non-empty array/);
	assert.throws(() => parseAllowList({ allowed: [] }), /non-empty array/);
	assert.throws(
		() => parseAllowList({ allowed: [{ match: 'a@b' }] }),
		/entry 0/,
	);
	assert.deepEqual(
		parseAllowList({ allowed: [{ match: ' a@b ', reason: ' why ' }] }),
		[{ match: 'a@b', reason: 'why' }],
	);
});

// ---------------------------------------------------------------------------
// CLI against real temporary repositories.
// ---------------------------------------------------------------------------

type RunResult = { code: number; stdout: string; stderr: string };

const run = (args: string[], cwd: string, env = {}): RunResult => {
	const result = spawnSync(process.execPath, [scriptPath, ...args], {
		encoding: 'utf8',
		cwd,
		env: { ...process.env, ...env },
	});

	return {
		code: result.status ?? 1,
		stdout: result.stdout ?? '',
		stderr: result.stderr ?? '',
	};
};

type Identity = { author?: string; committer?: string };

const identityEnv = ({ author = OWNER, committer = OWNER }: Identity) => ({
	GIT_AUTHOR_NAME: 'A',
	GIT_AUTHOR_EMAIL: author,
	GIT_COMMITTER_NAME: 'C',
	GIT_COMMITTER_EMAIL: committer,
});

const git = (cwd: string, args: string[], identity: Identity = {}): string =>
	execFileSync('git', args, {
		cwd,
		encoding: 'utf8',
		env: { ...process.env, ...identityEnv(identity) },
	}).trim();

const createRepo = (): string => {
	const directory = mkdtempSync(path.join(os.tmpdir(), 'commit-identity-'));
	git(directory, ['init', '-q', '-b', 'main']);
	git(directory, ['commit', '-q', '--allow-empty', '-m', 'root']);
	return directory;
};

const commit = (
	cwd: string,
	message: string,
	identity: Identity = {},
): string => {
	git(cwd, ['commit', '-q', '--allow-empty', '-m', message], identity);
	return git(cwd, ['rev-parse', 'HEAD']);
};

const rangeOf = (): string[] => ['--range', 'main~1..main'];

test('--range passes an allowed owner commit', () => {
	const repo = createRepo();
	commit(repo, 'fix: ok');

	assert.equal(run(rangeOf(), repo).code, 0);
});

test('--range refuses a commit authored by x@x and prints the fix', () => {
	const repo = createRepo();
	const sha = commit(repo, 'fix: bad', { author: 'x@x' });

	const result = run(rangeOf(), repo);

	assert.equal(result.code, 3);
	assert.match(result.stderr, new RegExp(`${sha.slice(0, 7)} author: x@x`));
	assert.match(result.stderr, /Never amend or rebase a pushed branch/);
	assert.match(result.stderr, /git cherry-pick -n <sha>/);
	assert.doesNotMatch(result.stderr, /cherry-pick -x/);
});

test('--range refuses a bad committer', () => {
	const repo = createRepo();
	commit(repo, 'fix: bad', { committer: 'x@x' });

	const result = run(rangeOf(), repo);

	assert.equal(result.code, 3);
	assert.match(result.stderr, /committer: x@x/);
});

test('--range refuses a Co-authored-by trailer outside the list', () => {
	const repo = createRepo();
	commit(repo, 'fix: trailer\n\nCo-authored-by: x <x@x>');

	const result = run(rangeOf(), repo);

	assert.equal(result.code, 3);
	assert.match(result.stderr, /co-author: x <x@x>/);
});

test('--range accepts Claude as co-author, Dependabot, the release bot and the GitHub committer', () => {
	const repo = createRepo();
	commit(repo, 'fix: ai\n\nCo-authored-by: Claude <noreply@anthropic.com>');
	commit(repo, 'chore(deps): bump', { author: DEPENDABOT });
	commit(repo, 'chore: release PublyApp', { author: RELEASE_BOT });
	commit(repo, 'fix: web', { committer: 'noreply@github.com' });

	assert.equal(run(['--range', 'main~4..main'], repo).code, 0);
});

test('--range is case-insensitive on the e-mail', () => {
	const repo = createRepo();
	commit(repo, 'fix: case', { author: 'RadanDevist@GMAIL.com' });

	assert.equal(run(rangeOf(), repo).code, 0);
});

test('--range reports every offending commit of the range', () => {
	const repo = createRepo();
	const first = commit(repo, 'one', { author: 'x@x' });
	const second = commit(repo, 'two', { committer: 'y@y' });

	const result = run(['--range', 'main~2..main'], repo);

	assert.equal(result.code, 3);
	assert.match(result.stderr, new RegExp(first.slice(0, 7)));
	assert.match(result.stderr, new RegExp(second.slice(0, 7)));
});

test('--range reaches the commits merged in by a merge commit', () => {
	const repo = createRepo();
	git(repo, ['switch', '-q', '-c', 'side']);
	const bad = commit(repo, 'side work', { author: 'x@x' });
	git(repo, ['switch', '-q', 'main']);
	commit(repo, 'main work');
	git(repo, ['merge', '-q', '--no-ff', '-m', 'Merge side', 'side']);

	const result = run(['--range', 'main~2..main'], repo);

	assert.equal(result.code, 3);
	assert.match(result.stderr, new RegExp(bad.slice(0, 7)));
});

test('--range passes a clean merge commit', () => {
	const repo = createRepo();
	git(repo, ['switch', '-q', '-c', 'side']);
	commit(repo, 'side work');
	git(repo, ['switch', '-q', 'main']);
	commit(repo, 'main work');
	git(repo, ['merge', '-q', '--no-ff', '-m', 'Merge side', 'side']);

	assert.equal(run(['--range', 'main~2..main'], repo).code, 0);
});

test('--range passes an empty range', () => {
	const repo = createRepo();

	assert.equal(run(['--range', 'main..main'], repo).code, 0);
});

test('--range exits 2 when the range cannot be computed (fail closed)', () => {
	const repo = createRepo();

	assert.equal(run(['--range', 'nope..main'], repo).code, 2);
});

test('bad arguments exit 2', () => {
	const repo = createRepo();

	assert.equal(run([], repo).code, 2);
	assert.equal(run(['--bogus', 'x'], repo).code, 2);
	assert.equal(run(['--range', 'nodots'], repo).code, 2);
});

let messageCount = 0;

const messageFile = (cwd: string, text: string): string => {
	const file = path.join(cwd, `COMMIT_EDITMSG_${messageCount++}`);
	writeFileSync(file, text);
	return file;
};

test('--message-file refuses the author git is about to use', () => {
	const repo = createRepo();
	const file = messageFile(repo, 'fix: pending\n');

	const result = run(
		['--message-file', file],
		repo,
		identityEnv({ author: 'x@x' }),
	);

	assert.equal(result.code, 3);
	assert.match(result.stderr, /the commit being made author:/);
	assert.match(result.stderr, /Set a real identity/);
	assert.doesNotMatch(result.stderr, /pushed branch|::error::/);
});

test('--message-file refuses a trailer outside the list, ignores comments', () => {
	const repo = createRepo();
	const bad = messageFile(repo, 'fix: t\n\nCo-authored-by: x <x@x>\n');
	const commented = messageFile(repo, 'fix: t\n# Co-authored-by: x <x@x>\n');

	assert.equal(run(['--message-file', bad], repo, identityEnv({})).code, 3);
	assert.equal(
		run(['--message-file', commented], repo, identityEnv({})).code,
		0,
	);
});

test('--message-file passes the owner and exits 2 on an unreadable file', () => {
	const repo = createRepo();
	const file = messageFile(repo, 'fix: ok\n');

	assert.equal(run(['--message-file', file], repo, identityEnv({})).code, 0);
	assert.equal(
		run(
			['--message-file', '/nonexistent/COMMIT_EDITMSG'],
			repo,
			identityEnv({}),
		).code,
		2,
	);
});

// ---------------------------------------------------------------------------
// The real .husky/commit-msg hook: only exit 3 refuses a commit.
// ---------------------------------------------------------------------------

test('the commit-msg hook refuses a foreign author and tolerates a broken run', () => {
	const repo = createRepo();
	const home = path.join(repo, 'home');
	mkdirSync(path.join(home, '.local/share/pnpm'), { recursive: true });
	writeFileSync(
		path.join(home, '.local/share/pnpm/pnpm'),
		'#!/bin/sh\n' +
			'if [ -n "$HOOK_STUB_EXIT" ]; then exit "$HOOK_STUB_EXIT"; fi\n' +
			'shift\nexec "$@"\n',
		{ mode: 0o755 },
	);
	const file = messageFile(repo, 'fix: subject\n');
	const runHook = (identity: Identity, stubExit?: string): RunResult => {
		const env: NodeJS.ProcessEnv = {
			...process.env,
			...identityEnv(identity),
			HOME: home,
		};

		if (stubExit !== undefined) {
			env.HOOK_STUB_EXIT = stubExit;
		}

		const result = spawnSync(
			'sh',
			[path.join(repoRoot(), '.husky/commit-msg'), file],
			{ encoding: 'utf8', cwd: repo, env },
		);

		return {
			code: result.status ?? 1,
			stdout: result.stdout ?? '',
			stderr: result.stderr ?? '',
		};
	};

	assert.equal(runHook({}).code, 0);

	const refused = runHook({ author: 'x@x' });

	assert.equal(refused.code, 1);
	assert.match(refused.stderr, /not on the allow-list/);

	const broken = runHook({ author: 'x@x' }, '1');

	assert.equal(broken.code, 0);
	assert.match(broken.stderr, /identity check could not run/);
});
