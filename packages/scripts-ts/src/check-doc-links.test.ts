import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, test } from 'vitest';

import { writeFixtureFile } from './test-support/write-fixture.ts';

// Executes the REAL check-doc-links.ts against throwaway git repositories,
// the same way ci-gate-aggregation.test.ts executes real workflow shells:
// the guard's behavior is asserted end-to-end (exit code + named offender),
// never via a restatement of its logic.
//
// These fixtures are the standing regression net for the #1357 guard: the
// write-once records exemption, the fence stripping, and the failure output
// shape are each pinned by a case here, so tightening or breaking any of
// them turns this suite red before a PR lands.

const scriptPath = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	'check-doc-links.ts',
);

const roots: string[] = [];

const makeRepo = async (files: Record<string, string>): Promise<string> => {
	const root = mkdtempSync(path.join(tmpdir(), 'check-doc-links-'));
	roots.push(root);
	for (const [relative, content] of Object.entries(files)) {
		await writeFixtureFile(root, relative, content);
	}
	const git = (...args: string[]) =>
		execFileSync('git', args, {
			cwd: root,
			stdio: ['ignore', 'ignore', 'pipe'],
		});
	git('init', '-q');
	git('config', 'user.email', 'guard@example.com');
	git('config', 'user.name', 'guard');
	git('add', '-A');
	git('commit', '-qm', 'fixture');
	return root;
};

// Writes files into an already-created fixture repo WITHOUT staging them, so
// they are visible to the working tree but invisible to `git ls-files`.
const plantUntracked = async (
	root: string,
	files: Record<string, string>,
): Promise<void> => {
	for (const [relative, content] of Object.entries(files)) {
		await writeFixtureFile(root, relative, content);
	}
};

afterAll(() => {
	for (const root of roots) {
		rmSync(root, { recursive: true, force: true });
	}
});

const runGuard = (root: string) =>
	spawnSync('node', [scriptPath], { cwd: root, encoding: 'utf8' });

test('passes when every relative link resolves', async () => {
	const root = await makeRepo({
		'docs/guides/a.md': 'See [index](../README.md) and [b](b.md).\n',
		'docs/guides/b.md': 'content\n',
		'docs/README.md': '[guides](guides)\n',
	});
	const result = runGuard(root);
	assert.equal(result.status, 0, result.stderr);
	assert.match(result.stdout, /doc links OK/);
});

test('fails naming file and line for a broken relative link', async () => {
	const root = await makeRepo({
		'docs/guides/a.md':
			'first line\n\nthird line links [gone](../deleted.md).\n',
	});
	const result = runGuard(root);
	assert.equal(result.status, 1);
	assert.match(result.stderr, /broken relative link/);
	assert.match(result.stderr, /docs\/guides\/a\.md:3: -> docs\/deleted\.md/);
});

test('ignores absolute URLs, pure anchors, and mailto-style schemes', async () => {
	const root = await makeRepo({
		'README.md':
			'[site](https://example.com/x) [anchor](#section) [mail](mailto:a@b.c) [image](https://example.com/i.png)\n',
	});
	const result = runGuard(root);
	assert.equal(result.status, 0, result.stderr);
});

test('docs/records bodies are exempt; other files still fail in the same repo', async () => {
	const root = await makeRepo({
		'docs/records/2026-01-01-analysis-frozen.md':
			'History moved on: [old home](../gone-dir/old-file.md) stands as evidence.\n',
		'docs/guides/live.md': '[gone](../also-deleted.md)\n',
	});
	const result = runGuard(root);
	assert.equal(result.status, 1);
	assert.match(result.stderr, /docs\/guides\/live\.md:1/);
	assert.doesNotMatch(result.stderr, /2026-01-01-analysis-frozen\.md/);
});

test('fenced code blocks are not scanned', async () => {
	const root = await makeRepo({
		'docs/guides/example.md': [
			'Real prose.',
			'',
			'```',
			'[not scanned](./does-not-exist.md)',
			'~~~',
			'[also not scanned](./nor-this.md)',
			'~~~',
			'```',
			'',
			'Done.\n',
		].join('\n'),
	});
	const result = runGuard(root);
	assert.equal(result.status, 0, result.stderr);
});

test('directory links resolve only when something is tracked beneath them', async () => {
	const root = await makeRepo({
		'README.md': '[ok](docs) [bad](missing-dir)\n',
		'docs/guides/page.md': 'content\n',
	});
	const result = runGuard(root);
	assert.equal(result.status, 1);
	assert.match(result.stderr, /README\.md:1: -> missing-dir/);
	assert.doesNotMatch(result.stderr, /-> docs\b/);
});

test('reference-style definitions are checked like inline links', async () => {
	const root = await makeRepo({
		'README.md': '[ref]: ./nowhere/target.md\nUse [a reference][ref].\n',
	});
	const result = runGuard(root);
	assert.equal(result.status, 1);
	assert.match(result.stderr, /README\.md:1: -> nowhere\/target\.md/);
});

// Round-1 review (r1 MAJOR): the RED proof planted a broken link as an
// UNTRACKED file and the guard — scanning `git ls-files` only — stayed green.
// A local run must catch an unstaged broken link too: the guard now scans
// tracked files PLUS untracked non-ignored working-tree files.
test('a broken link in an untracked non-ignored file fails the guard', async () => {
	const root = await makeRepo({
		'docs/guides/a.md': 'content\n',
	});
	await plantUntracked(root, {
		'docs/guides/unstaged.md': 'broken [link](./no-such-target.md) here.\n',
	});
	const result = runGuard(root);
	assert.equal(result.status, 1);
	assert.match(result.stderr, /broken relative link/);
	assert.match(
		result.stderr,
		/docs\/guides\/unstaged\.md:1: -> docs\/guides\/no-such-target\.md/,
	);
});

test('untracked files are scanned but ignored files stay out of scope', async () => {
	const root = await makeRepo({
		'.gitignore': 'ignored-dir/\n',
		'docs/guides/a.md': 'content\n',
	});
	await plantUntracked(root, {
		'ignored-dir/skip-me.md': 'broken [link](../nope.md)\n',
		'docs/guides/unstaged-ok.md': '[resolves](a.md) fine.\n',
	});
	const result = runGuard(root);
	assert.equal(result.status, 0, result.stderr);
	assert.match(result.stdout, /doc links OK/);
});

// Round-1 review (r1 MEDIUM): the prune inventory counted code files among
// the survival surfaces, but the guard only scanned *.md — a code comment
// referencing a deleted docs path went unguarded. The guard now scans the
// code surfaces (apps/, packages/, .github/, justfile, AGENTS.md, DESIGN.md)
// for docs/ path literals that do not exist.
test('existing docs/ literals in code surfaces pass', async () => {
	const root = await makeRepo({
		'docs/guides/real.md': 'content\n',
		'docs/records/2026-01-01-analysis-x.md': 'frozen\n',
		'apps/pkg/constants.ts':
			'// Rules: docs/guides/real.md and docs/records/2026-01-01-analysis-x.md.\n',
		justfile: '# see docs/guides/real.md\nlint:\n\techo lint\n',
	});
	const result = runGuard(root);
	assert.equal(result.status, 0, result.stderr);
	assert.match(result.stdout, /doc links OK/);
});

test('a broken docs/ literal in code fails naming file and line', async () => {
	const root = await makeRepo({
		'docs/guides/other.md': 'content\n',
		'apps/pkg/constants.ts': 'export const GUIDE = "docs/guides/missing.md";\n',
	});
	const result = runGuard(root);
	assert.equal(result.status, 1);
	assert.match(result.stderr, /broken docs\/ path literal/);
	assert.match(
		result.stderr,
		/apps\/pkg\/constants\.ts:1: -> docs\/guides\/missing\.md/,
	);
});

test('URLs, branch names, and test files stay out of the literal scan', async () => {
	const root = await makeRepo({
		'packages/lint/src/rule.ts':
			'// See https://oxc.rs/docs/guide/usage/linter/js-plugins.html\n',
		'DESIGN.md':
			'decision recorded on branch `docs/spec-epic-c-social-accounts`.\n',
		'apps/pkg/fake.test.ts': '// fixture claims docs/guides/fake.md exists\n',
	});
	const result = runGuard(root);
	assert.equal(result.status, 0, result.stderr);
	assert.match(result.stdout, /doc links OK/);
});

test('the audit decision table is exempt: it maps the pre-prune tree', async () => {
	const root = await makeRepo({
		'packages/scripts-ts/src/audit-docs-prune.ts':
			"const MOVES = {\n\t'docs/superpowers/specs/2026-08-01-x-design.md': { action: 'move' },\n};\n",
	});
	const result = runGuard(root);
	assert.equal(result.status, 0, result.stderr);
});

test('fixtures under a test directory are exempt: preserved historical artifacts', async () => {
	const root = await makeRepo({
		'packages/scripts-ts/src/fixtures/historical-runbook.md':
			'Companion: [design](../production-deployment-design.md) and [runbook](../production-deploy-runbook.md).\n',
		'docs/guides/live.md': 'content\n',
	});
	const result = runGuard(root);
	assert.equal(result.status, 0, result.stderr);
	assert.match(result.stdout, /doc links OK/);
});
