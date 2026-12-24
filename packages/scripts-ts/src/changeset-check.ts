import { execFileSync } from 'node:child_process';
import process from 'node:process';

import { isDirectRun } from './is-direct-run.ts';

// CI check for the release-note rule (issue #2927), modelled on radan-ui's. Title,
// branch, labels and SHAs arrive through the environment, never a shell line, and
// the base SHA is validated before it reaches git. The merge queue passes (no title).
//
//   EVENT_NAME=… node packages/scripts-ts/src/changeset-check.ts

const TEST_FILE = /(^|\/)[^/]*(\.test|\.spec|\.Spec|\.Tests)\.(ts|tsx|cs)$/;
const TEST_DIRECTORY = /(^|\/)(Tests|tests|__tests__)\//;
const GENERATED_FILE = /(^|\/)[^/]*(\.gen\.ts|\.gen\.tsx|\.g\.cs)$/;
const GENERATED_EXACT = new Set([
	'apps/api/openapi.json',
	'apps/front/src/routeTree.gen.ts',
]);
/** Source that ships to production, one entry per runtime surface. */
const SHIPPED_TREE = ['apps/api/', 'apps/front/src/', 'packages/shared-ts/'];
/** A note is one Markdown file under `.changeset/`, README excluded. */
const NOTE = /^\.changeset\/([^/]+)\.md$/;
const SHIPPED_TITLE = /^(feat|fix|perf)(\([^)]*\))?!?:/i;
const RELEASE_BRANCH = 'changeset-release/';
export const NO_CHANGESET_LABEL = 'no-changeset';
const FULL_SHA = /^[0-9a-f]{40}$/i;
const FAILURE = [
	'This pull request changes shipped code and its title is feat, fix or perf,',
	'or contains "!". It needs a release note.',
	'',
	'Run: pnpm changeset',
	'Pick "publyapp", minor or patch, and write one plain English sentence',
	'(see docs/guides/releases.md), or add the "no-changeset" label.',
].join('\n');

const isTestPath = (file: string): boolean =>
	TEST_FILE.test(file) || TEST_DIRECTORY.test(file);

const isGeneratedPath = (file: string): boolean =>
	GENERATED_EXACT.has(file) || GENERATED_FILE.test(file);

export const isShippedPath = (file: string): boolean =>
	!isTestPath(file) &&
	!isGeneratedPath(file) &&
	SHIPPED_TREE.some((tree) => file.startsWith(tree));

/** A title is `feat`, `fix`, `perf`, scoped or not, or carries a `!`. */
export const announcesChange = (title: string): boolean =>
	SHIPPED_TITLE.test(title) || title.includes('!');

export const hasAddedNote = (addedFiles: readonly string[]): boolean =>
	addedFiles.some((file) => {
		const match = NOTE.exec(file);
		return match !== null && match[1].toLowerCase() !== 'readme';
	});

/** The failure message, or `null` on success; merge_group has no PR title. */
export const decideCheck = (input: {
	readonly eventName: string;
	readonly title: string;
	readonly headRef: string;
	readonly labels: readonly string[];
	readonly changedFiles: readonly string[];
	readonly addedFiles: readonly string[];
}): string | null => {
	if (
		input.eventName === 'merge_group' ||
		input.headRef.startsWith(RELEASE_BRANCH)
	) {
		return null;
	}
	if (
		input.labels.includes(NO_CHANGESET_LABEL) ||
		!announcesChange(input.title)
	) {
		return null;
	}
	if (
		!input.changedFiles.some(isShippedPath) ||
		hasAddedNote(input.addedFiles)
	) {
		return null;
	}
	return FAILURE;
};

const env = (name: string): string => process.env[name] ?? '';

const git = (args: readonly string[]): string =>
	execFileSync('git', [...args], {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	});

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
	if (env('EVENT_NAME') === 'merge_group') {
		return null;
	}
	const base = env('PR_BASE_SHA').trim();
	if (!FULL_SHA.test(base)) {
		throw new Error(`PR_BASE_SHA is not a full commit SHA ("${base}").`);
	}
	return decideCheck({
		eventName: env('EVENT_NAME'),
		title: env('PR_TITLE'),
		headRef: env('PR_HEAD_REF'),
		labels: parseLabels(env('PR_LABELS')),
		changedFiles: paths(git(['diff', '--name-only', `${base}...HEAD`])),
		addedFiles: paths(
			git(['diff', '--name-only', '--diff-filter=A', `${base}...HEAD`]),
		),
	});
};

const main = (): number => {
	try {
		const failure = run();
		if (failure === null) {
			process.stdout.write('Release note check passed.\n');
			return 0;
		}
		process.stderr.write(`${failure}\n`);
		return 1;
	} catch (error) {
		process.stderr.write(
			`changeset-check: ${error instanceof Error ? error.message : String(error)}\n`,
		);
		return 1;
	}
};

if (isDirectRun(import.meta.url)) {
	process.exitCode = main();
}
