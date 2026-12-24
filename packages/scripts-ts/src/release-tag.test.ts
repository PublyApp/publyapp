import assert from 'node:assert/strict';

import { test } from 'vitest';

import {
	decideRelease,
	type DeployRun,
	deployedShaOf,
	findChangelogSection,
	highestTaggedVersion,
	parseAppVersion,
	readPinnedReleaseSha,
	runRelease,
	type ReleaseCommands,
} from './release-tag.ts';

// Issue #2927: prove the deployed SHA, tag only a version that has no tag, and
// never tag a rollback or a second deploy of the same version.

const SHA = '5a6b2a712e4ae880fe2e7e7c12f892c9f43e11bb';

const run = (overrides: Partial<DeployRun> = {}): DeployRun => ({
	displayTitle: `deploy ${SHA}`,
	event: 'workflow_run',
	headSha: SHA,
	...overrides,
});

const commands = (
	overrides: Partial<ReleaseCommands> = {},
): ReleaseCommands => {
	const published: { tag: string; sha: string; notes: string }[] = [];
	const base: ReleaseCommands = {
		deployRun: () => run(),
		productionPin: () => SHA,
		fileAt: (_sha, file) =>
			file === 'package.json'
				? '{"name":"publyapp","version":"0.1.0"}'
				: '# publyapp\n\n## 0.1.0\n\n### Minor Changes\n\n- **New** — A workspace.\n',
		tags: () => [],
		publishRelease: (tag, sha, notes) => {
			published.push({ tag, sha, notes });
		},
	};
	return Object.assign(base, overrides);
};

test('a successful run proves its SHA from the title, never from head_sha alone', () => {
	assert.equal(deployedShaOf(run()), SHA);
	assert.equal(
		deployedShaOf(
			run({ displayTitle: `deploy ${SHA}`, event: 'workflow_dispatch' }),
		),
		SHA,
	);
	assert.equal(
		deployedShaOf(run({ displayTitle: '', event: 'workflow_run' })),
		SHA,
	);
	assert.throws(
		() => deployedShaOf(run({ displayTitle: '', event: 'workflow_dispatch' })),
		/Cannot prove the deployed SHA/,
	);
	assert.throws(
		() =>
			deployedShaOf(
				run({ displayTitle: 'deploy deadbeef', event: 'workflow_dispatch' }),
			),
		/Cannot prove the deployed SHA/,
	);
});

test('a production compose file proves one release SHA, or none when ambiguous', () => {
	const compose = [
		`image: ghcr.io/publyapp/publyapp-api:${SHA}`,
		`image: ghcr.io/publyapp/publyapp-migrate:${SHA}`,
		`image: ghcr.io/publyapp/publyapp-front:${SHA}`,
	].join('\n');
	assert.equal(readPinnedReleaseSha(compose), SHA);
	assert.equal(readPinnedReleaseSha('image: ghcr.io/x/y:latest'), null);
	assert.equal(
		readPinnedReleaseSha(`${compose}\nimage: ghcr.io/x/y:${'a'.repeat(40)}`),
		null,
	);
});

test('the version is read from the deployed package.json', () => {
	assert.equal(parseAppVersion('{"version":"0.2.3"}'), '0.2.3');
	assert.throws(
		() => parseAppVersion('{"name":"publyapp"}'),
		/no string version/,
	);
});

test('the changelog section is exactly this version, stops at the next one, and never empty', () => {
	const changelog = [
		'# publyapp',
		'',
		'## 0.2.0',
		'',
		'### Minor Changes',
		'',
		'- **New** — Two.',
		'',
		'## 0.1.0',
		'',
		'### Minor Changes',
		'',
		'- **New** — One.',
		'',
		'## 10.1.0',
		'',
		'- **New** — Ten.',
	].join('\n');

	assert.equal(
		findChangelogSection(changelog, '0.1.0'),
		'### Minor Changes\n\n- **New** — One.',
	);
	assert.equal(findChangelogSection(changelog, '0.3.0'), null);
	assert.equal(findChangelogSection('## 0.1.0\n\n', '0.1.0'), null);
});

test('the highest tag is semver, not lexicographic', () => {
	const highest = highestTaggedVersion([
		'v0.1.0',
		'v0.10.0',
		'v0.9.9',
		'old-front-final',
	]);
	assert.deepEqual(highest, [0, 10, 0]);
});

test('a missing tag is released; an existing tag, a rollback and 0.0.0 create nothing', () => {
	const changelog = '## 0.1.0\n\n- **New** — A workspace.\n';

	assert.deepEqual(
		decideRelease({ version: '0.1.0', changelog: () => changelog, tags: [] }),
		{
			tag: 'v0.1.0',
			notes: '- **New** — A workspace.',
		},
	);

	for (const tags of [['v0.1.0'], ['v0.2.0'], ['v0.2.0', 'v0.10.0']]) {
		assert.equal(
			decideRelease({ version: '0.1.0', changelog: () => changelog, tags }),
			null,
			tags.join(','),
		);
	}

	assert.equal(
		decideRelease({ version: '0.0.0', changelog: () => '', tags: [] }),
		null,
	);
});

test('a rollback never reads the changelog it will not publish', () => {
	let published = 0;
	const rollback = commands({
		tags: () => ['v0.2.0'],
		fileAt: (_sha, file) => {
			if (file === 'CHANGELOG.md') {
				throw new Error('CHANGELOG.md must not be read for a rollback');
			}
			return '{"name":"publyapp","version":"0.1.0"}';
		},
		publishRelease: () => {
			published += 1;
		},
	});
	assert.equal(
		runRelease(rollback, () => undefined),
		0,
	);
	assert.equal(published, 0);
});

test('a missing changelog section fails instead of publishing empty notes', () => {
	assert.throws(
		() =>
			decideRelease({
				version: '0.1.0',
				changelog: () => '# publyapp\n',
				tags: [],
			}),
		/no "## 0\.1\.0" section/,
	);
});

test('the service publishes a tag, notes and the proven SHA', () => {
	const lines: string[] = [];
	const publish = commands();
	const status = runRelease(publish, (line) => lines.push(line));

	assert.equal(status, 0);
	assert.deepEqual(lines, [`v0.1.0 released on ${SHA}.`]);
});

test('the service does nothing on a second deploy or a rollback', () => {
	let published = 0;
	const secondDeploy = commands({
		tags: () => ['v0.1.0'],
		publishRelease: () => {
			published += 1;
		},
	});
	const status = runRelease(secondDeploy, () => undefined);

	assert.equal(status, 0);
	assert.equal(published, 0);

	const rollback = commands({
		fileAt: (_sha, file) =>
			file === 'package.json'
				? '{"version":"0.1.0"}'
				: '## 0.1.0\n\n- **Fixed** — A bug.\n',
		tags: () => ['v0.2.0'],
		publishRelease: () => {
			published += 1;
		},
	});
	assert.equal(
		runRelease(rollback, () => undefined),
		0,
	);
	assert.equal(published, 0);
});

test('the service refuses a SHA production never pinned', () => {
	assert.throws(
		() => runRelease(commands({ productionPin: () => null }), () => undefined),
		/origin\/production does not pin/,
	);
});

test('the service leaves 0.0.0 alone without reading a changelog', () => {
	const lines: string[] = [];
	const status = runRelease(
		commands({
			fileAt: (_sha, file) =>
				file === 'package.json' ? '{"version":"0.0.0"}' : '',
		}),
		(line) => lines.push(line),
	);

	assert.equal(status, 0);
	assert.match(lines[0], /0\.0\.0/);
});
