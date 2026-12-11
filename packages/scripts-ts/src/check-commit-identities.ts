import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';

import { findCoAuthorTrailers } from './check-no-coauthor-trailer.ts';
import {
	buildIsAllowed,
	emailOf,
	findViolations,
	parseAllowList,
	type CommitIdentities,
	type IdentityViolation,
} from './commit-identity-policy.ts';
import { isDirectRun } from './is-direct-run.ts';
import type { JsonValue } from './json-value.ts';

// Refuses a commit whose author, committer or `Co-authored-by` e-mail is not
// on `commit-identity-allow-list.json` (issue #2811: an agent committed as
// `x <x@x>`, and the squash merge turned it into a trailer on develop).
//
// Two callers, one rule (`commit-identity-policy.ts`):
//   - `.husky/commit-msg` runs `--message-file <path>`: the commit being made
//     (author and committer from `git var`, trailers from the message).
//   - the PR check in `.github/workflows/ci.yml` runs `--range base..head`
//     over the PR's own commits, the net for `git commit --no-verify`.
//
// Exit codes: 0 = clean, 3 = identity refused (its own code, like
// check-no-coauthor-trailer), 2 = broken check. A broken check never passes
// in CI (any non-zero fails the step); the hook falls back on 2.

/** Port: where the commits to judge come from. */
export interface CommitIdentitySource {
	read(): CommitIdentities[];
}

const git = (args: string[]): string =>
	execFileSync('git', args, {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	});

/** The `Co-authored-by` identities of a message (`Name <mail>` after the key). */
const coAuthorsOf = (message: string): string[] =>
	findCoAuthorTrailers(message).map((line) =>
		line.replace(/^\s*co-authored-by:/i, '').trim(),
	);

/** Adapter: the commit being made, read in a `commit-msg` hook. */
export const pendingCommitSource = (
	messageFile: string,
): CommitIdentitySource => ({
	read: () => [
		{
			label: 'the commit being made',
			author: git(['var', 'GIT_AUTHOR_IDENT']).trim(),
			committer: git(['var', 'GIT_COMMITTER_IDENT']).trim(),
			coAuthors: coAuthorsOf(readFileSync(messageFile, 'utf8')),
		},
	],
});

const FIELD = '\x1f';
const RECORD = '\x1e';

/** Adapter: the commits of a `base..head` range (merge commits included). */
export const rangeCommitSource = (range: string): CommitIdentitySource => ({
	read: () =>
		git(['log', `--format=%H${FIELD}%ae${FIELD}%ce${FIELD}%B${RECORD}`, range])
			.split(RECORD)
			.filter((record) => record.trim() !== '')
			.map((record) => {
				const [sha, author, committer, ...message] = record
					.replace(/^\n/, '')
					.split(FIELD);

				if (!sha || author === undefined || committer === undefined) {
					throw new Error(`could not parse "git log ${range}" output`);
				}

				return {
					label: sha.slice(0, 7),
					author,
					committer,
					coAuthors: coAuthorsOf(message.join(FIELD)),
				};
			}),
});

const ALLOW_LIST_URL = new URL(
	'./commit-identity-allow-list.json',
	import.meta.url,
);

const loadIsAllowed = (): ((identity: string) => boolean) => {
	const document = JSON.parse(
		readFileSync(ALLOW_LIST_URL, 'utf8'),
	) as JsonValue;

	return buildIsAllowed(parseAllowList(document));
};

/** The fix text: amend and rebase are forbidden on a pushed branch. */
export const describeViolations = (
	violations: readonly IdentityViolation[],
): string[] => [
	'❌ Commit identity refused — not on packages/scripts-ts/src/commit-identity-allow-list.json:',
	...violations.map(
		(violation) =>
			`   ${violation.label} ${violation.field}: ${violation.identity} (e-mail "${emailOf(violation.identity)}")`,
	),
	'   Amend is forbidden on pushed branches: open a new branch from the last good commit',
	'   and cherry-pick the work with your real identity (git cherry-pick -x <sha>).',
	'   Not yet committed: fix the author with `git config user.name/user.email`, then commit again.',
];

/** Judges every commit of a source; one line per refused identity. */
export const checkSource = (
	source: CommitIdentitySource,
	isAllowed: (identity: string) => boolean,
): IdentityViolation[] => findViolations(source.read(), isAllowed);

const USAGE = `usage:
  check-commit-identities.ts --message-file <path>
  check-commit-identities.ts --range <base>..<head>`;

const sourceFromArgs = (argv: string[]): CommitIdentitySource => {
	const [flag, value, ...rest] = argv;

	if (value === undefined || rest.length > 0) {
		throw new Error(USAGE);
	}

	if (flag === '--message-file') {
		return pendingCommitSource(value);
	}

	if (flag === '--range' && value.includes('..')) {
		return rangeCommitSource(value);
	}

	throw new Error(USAGE);
};

const run = (): void => {
	const source = sourceFromArgs(process.argv.slice(2));
	const violations = checkSource(source, loadIsAllowed());

	if (violations.length > 0) {
		console.error(`\n${describeViolations(violations).join('\n')}\n`);
		console.error('::error::Commit identity not on the allow-list; see above.');
		process.exit(3);
	}
};

if (isDirectRun(import.meta.url)) {
	try {
		run();
	} catch (error) {
		console.error(
			`check-commit-identities: ${error instanceof Error ? error.message : String(error)}`,
		);
		process.exit(2);
	}
}
