import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import process from 'node:process';

import { isDirectRun } from './is-direct-run.ts';
import { isReleasePullRequest } from './release-pull-request.ts';

// CI check for the release-note rule (issue #2927). It diffs the pull request
// against its own first parent, so a stale base SHA never leaks another
// author's files. The merge queue passes.
//
//   EVENT_NAME=… node packages/scripts-ts/src/changeset-check.ts

const TEST = /(^|\/)[^/]*(\.test|\.spec|\.Spec|\.Tests)\.(ts|tsx|cs)$/;
const TEST_DIR = /(^|\/)(Tests|tests|__tests__)\//;
const GENERATED = /(^|\/)[^/]*(\.gen\.ts|\.gen\.tsx|\.g\.cs)$/;
const GENERATED_EXACT = new Set([
	'apps/api/openapi.json',
	'apps/front/src/routeTree.gen.ts',
]);
/** Source that ships to production, one entry per runtime surface. */
const SHIPPED = [
	'packages/shared-ts/',
	'apps/front/server.ts',
	'apps/front/public/',
	'apps/front/src/',
	'apps/api/',
];
const NOTE = /^\.changeset\/([^/]+)\.md$/;
const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---/;
const PRODUCT = /^['"]?publyapp['"]?: (patch|minor|major)$/;
const TITLE = /^(feat|fix|perf)(\([^)]*\))?!?:/i;
export const NO_CHANGESET_LABEL = 'no-changeset';
const FAILURE = [
	'This pull request changes shipped code and needs a release note.',
	'Run `pnpm changeset`, pick "publyapp", write one plain English sentence',
	'(see docs/guides/releases.md), or add the "no-changeset" label.',
].join('\n');
const INVALID = [
	'The .changeset note you added does not name the product version.',
	"Its front matter must be exactly one line: 'publyapp': patch, minor or major.",
].join('\n');

export const isShippedPath = (file: string): boolean =>
	!TEST.test(file) &&
	!TEST_DIR.test(file) &&
	!GENERATED_EXACT.has(file) &&
	!GENERATED.test(file) &&
	SHIPPED.some((tree) => file.startsWith(tree));

/** A title is `feat`, `fix`, `perf`, scoped or not, or carries a `!`. */
export const announcesChange = (title: string): boolean =>
	TITLE.test(title) || title.includes('!');

/** One added note is valid when its front matter has only the product line. */
export const isReleaseNote = (markdown: string): boolean => {
	const body = FRONT_MATTER.exec(markdown)?.[1].trim();
	return body !== undefined && !body.includes('\n') && PRODUCT.test(body);
};

/** The failure message, or `null` on success; merge_group has no PR title. */
export const decideCheck = (input: {
	readonly eventName: string;
	readonly title: string;
	readonly headRef: string;
	readonly headRepo: string;
	readonly repository: string;
	readonly labels: readonly string[];
	readonly changedFiles: readonly string[];
	readonly notes: readonly string[];
}): string | null => {
	const { eventName, title, labels, changedFiles, notes } = input;
	if (eventName === 'merge_group' || isReleasePullRequest(input)) {
		return null;
	}
	if (labels.includes(NO_CHANGESET_LABEL) || !announcesChange(title)) {
		return null;
	}
	if (!changedFiles.some(isShippedPath)) {
		return null;
	}
	if (notes.some(isReleaseNote)) {
		return null;
	}
	return notes.length > 0 ? INVALID : FAILURE;
};

const git = (args: readonly string[]): string =>
	execFileSync('git', [...args], {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	}).trim();

const paths = (output: string): string[] =>
	output.split('\n').filter((line) => line !== '');

/** Labels arrive as the JSON array the workflow emits; anything else fails loud. */
const parseLabels = (raw: string): string[] => {
	const parsed: unknown = raw.trim() === '' ? [] : JSON.parse(raw);
	if (
		!Array.isArray(parsed) ||
		parsed.some((item) => typeof item !== 'string')
	) {
		throw new Error('PR_LABELS must be a JSON array of label names.');
	}
	return parsed;
};

const run = (): string | null => {
	if (process.env.EVENT_NAME === 'merge_group') {
		return null;
	}
	const range = 'HEAD^1...HEAD';
	const diff = git(['diff', '--name-only', range]);
	const added = git(['diff', '--name-only', '--diff-filter=A', range]);
	return decideCheck({
		eventName: process.env.EVENT_NAME ?? '',
		title: process.env.PR_TITLE ?? '',
		headRef: process.env.PR_HEAD_REF ?? '',
		headRepo: process.env.PR_HEAD_REPO ?? '',
		repository: process.env.GITHUB_REPOSITORY ?? '',
		labels: parseLabels(process.env.PR_LABELS ?? ''),
		changedFiles: paths(diff),
		notes: paths(added).flatMap((file) => {
			const match = NOTE.exec(file);
			if (match === null || match[1].toLowerCase() === 'readme') {
				return [];
			}
			return [readFileSync(file, 'utf8')];
		}),
	});
};

if (isDirectRun(import.meta.url)) {
	const failure = run();
	if (failure === null) {
		process.stdout.write('Release note check passed.\n');
	} else {
		process.stderr.write(`${failure}\n`);
		process.exitCode = 1;
	}
}
