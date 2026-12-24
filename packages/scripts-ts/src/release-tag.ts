import { execFileSync } from 'node:child_process';
import process from 'node:process';

import { isDirectRun } from './is-direct-run.ts';
import { isRecord } from './json-value.ts';

// After "deploy production" succeeds, tag the shipped commit and publish every
// changelog section above the highest existing tag (issue #2927).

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
	if (match !== null) {
		return match[1];
	}
	throw new Error(`Cannot prove the deployed SHA from "${displayTitle}".`);
};

const productionPin = (): string | null => {
	git(['fetch', '--quiet', 'origin', PRODUCTION]);
	const shas = [
		...git(['show', 'origin/production:dokploy.yml']).matchAll(PIN),
	].map((match) => match[1].toLowerCase());
	return new Set(shas).size === 1 ? shas[0] : null;
};

const sections = (changelog: string): { version: string; notes: string }[] =>
	changelog
		.split(/^## (?=\d+\.\d+\.\d+$)/m)
		.slice(1)
		.map((block) => {
			const [version, ...lines] = block.split(/\r?\n/);
			return { version, notes: lines.join('\n').trim() };
		});

const versionRank = (version: string): number => {
	const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number);
	return major * 1_000_000 + minor * 1_000 + patch;
};

const hasRelease = (tag: string): boolean => {
	try {
		gh(['release', 'view', tag]);
		return true;
	} catch {
		return false;
	}
};

const release = (): string => {
	const sha = shaOf(process.env.DEPLOY_TITLE ?? '');
	if (productionPin() !== sha) {
		throw new Error(`origin/production does not pin ${sha}.`);
	}
	if (git(['ls-tree', '--name-only', sha, PACKAGE]) === '') {
		return `No ${PACKAGE} at ${sha}: nothing to release.`;
	}
	const packageJson: unknown = JSON.parse(git(['show', `${sha}:${PACKAGE}`]));
	if (!isRecord(packageJson) || typeof packageJson.version !== 'string') {
		throw new Error(`${PACKAGE} has no string version.`);
	}
	const version = packageJson.version;
	if (version === '0.0.0') {
		return '0.0.0 is not a release.';
	}
	const tag = `v${version}`;
	git(['fetch', '--quiet', '--tags', 'origin']);
	const existing = git(['tag', '--sort=-v:refname'])
		.split('\n')
		.filter((item) => TAG.test(item));
	const own = existing.includes(tag);
	if (own && hasRelease(tag)) {
		return `${version} is already released: nothing to release.`;
	}
	const highest = existing[0] ?? null;
	if (
		!own &&
		highest !== null &&
		versionRank(version) <= versionRank(highest.slice(1))
	) {
		return `${version} is not above ${highest}: a rollback or a second deploy, nothing to release.`;
	}
	const all = sections(git(['show', `${sha}:${CHANGELOG}`]));
	const current = all.findIndex((section) => section.version === version);
	if (current === -1) {
		throw new Error(`${CHANGELOG} has no "## ${version}" section.`);
	}
	const previous = existing.find(
		(item) => versionRank(item.slice(1)) < versionRank(version),
	);
	const released =
		previous === undefined
			? all.length
			: all.findIndex((s) => `v${s.version}` === previous);
	if (released === -1) {
		throw new Error(`${CHANGELOG} has no section for ${previous}.`);
	}
	const notes = all
		.slice(0, released)
		.map((s) => s.notes)
		.join('\n\n');
	if (notes === '') {
		throw new Error(`No changelog notes above ${previous ?? 'no tag'}.`);
	}
	if (!own) {
		git(['tag', tag, sha]);
		git(['push', 'origin', tag]);
	}
	gh(['release', 'create', tag, '--verify-tag', '--notes', notes]);
	return `${tag} ${own ? 'release created' : 'released'} on ${sha}.`;
};

if (isDirectRun(import.meta.url)) {
	process.stdout.write(`${release()}\n`);
}
