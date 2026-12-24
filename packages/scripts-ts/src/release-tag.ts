import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { isDirectRun } from './is-direct-run.ts';
import { isRecord } from './json-value.ts';

// After "deploy production" succeeds, tag the commit it shipped and publish every
// changelog section above the highest existing tag (issue #2927). The tag is pushed
// before the release, and `--verify-tag` refuses a second tag.

const TITLE = /^deploy\s+([0-9a-f]{40})$/i;
const PIN = /:([0-9a-f]{40})(?:\s|$)/gim;
const TAG = /^v\d+\.\d+\.\d+$/;
const PRODUCTION = '+refs/heads/production:refs/remotes/origin/production';
const PACKAGE = 'packages/publyapp/package.json';
const CHANGELOG = 'packages/publyapp/CHANGELOG.md';

const command = (name: string, args: readonly string[]): string =>
	execFileSync(name, [...args], {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	}).trim();
const git = (args: readonly string[]): string => command('git', args);
const gh = (args: readonly string[]): string => command('gh', args);

const shaOf = (displayTitle: string): string => {
	const match = TITLE.exec(displayTitle.trim());
	if (match === null) {
		throw new Error(`Cannot prove the deployed SHA from "${displayTitle}".`);
	}
	return match[1];
};

const productionPin = (): string | null => {
	git(['fetch', '--quiet', 'origin', PRODUCTION]);
	const shas = new Set<string>();
	for (const match of git(['show', 'origin/production:dokploy.yml']).matchAll(
		PIN,
	)) {
		shas.add(match[1].toLowerCase());
	}
	return shas.size === 1 ? [...shas][0] : null;
};

const versionOf = (packageJson: string): string => {
	const parsed: unknown = JSON.parse(packageJson);
	if (!isRecord(parsed) || typeof parsed.version !== 'string') {
		throw new Error(`${PACKAGE} has no string version.`);
	}
	return parsed.version;
};

/** Every `## X.Y.Z` section, in changelog order, heading excluded. */
const sections = (changelog: string): { version: string; notes: string }[] =>
	changelog
		.split(/^## (?=\d+\.\d+\.\d+$)/m)
		.slice(1)
		.map((block) => {
			const [version, ...lines] = block.split(/\r?\n/);
			return { version, notes: lines.join('\n').trim() };
		});

const highestTag = (): string | null => {
	git(['fetch', '--quiet', '--tags', 'origin']);
	const tags = git(['tag', '--sort=-v:refname']).split('\n');
	return tags.find((tag) => TAG.test(tag)) ?? null;
};

const publish = (tag: string, sha: string, notes: string): void => {
	const directory = mkdtempSync(path.join(os.tmpdir(), 'publyapp-release-'));
	const notesPath = path.join(directory, 'notes.md');
	try {
		writeFileSync(notesPath, `${notes}\n`);
		git(['tag', tag, sha]);
		git(['push', 'origin', tag]);
		gh(['release', 'create', tag, '--verify-tag', '--notes-file', notesPath]);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
};

const release = (): string => {
	const sha = shaOf(process.env.DEPLOY_TITLE ?? '');
	if (productionPin() !== sha) {
		throw new Error(`origin/production does not pin ${sha}.`);
	}
	const version = versionOf(git(['show', `${sha}:${PACKAGE}`]));
	if (version === '0.0.0') {
		return '0.0.0 is not a release.';
	}
	const all = sections(git(['show', `${sha}:${CHANGELOG}`]));
	const current = all.findIndex((section) => section.version === version);
	if (current === -1) {
		throw new Error(`${CHANGELOG} has no "## ${version}" section.`);
	}
	const tag = highestTag();
	const released =
		tag === null ? all.length : all.findIndex((s) => `v${s.version}` === tag);
	if (released === -1) {
		throw new Error(`${CHANGELOG} has no section for ${tag}.`);
	}
	if (current >= released) {
		return `${version} is already released, a rollback, or 0.0.0: nothing to release.`;
	}
	const notes = all
		.slice(0, released)
		.map((s) => s.notes)
		.join('\n\n');
	if (notes === '') {
		throw new Error(`No changelog notes above ${tag ?? 'no tag'}.`);
	}
	publish(`v${version}`, sha, notes);
	return `v${version} released on ${sha}.`;
};

if (isDirectRun(import.meta.url)) {
	process.stdout.write(`${release()}\n`);
}
