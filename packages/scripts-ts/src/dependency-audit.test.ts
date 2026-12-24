import assert from 'node:assert/strict';
import {
	chmodSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { test } from 'vitest';

import {
	closeIssue,
	ISSUE_MARKER,
	publishIssue,
	renderIssueBody,
} from './dependency-audit-issue.ts';
import {
	atLevel,
	compareAuditFindings,
	normalizeNuget,
	npmOutcome,
	parseLevel,
	parseNpmAudit,
	resolveBase,
} from './dependency-audit.ts';
import type { Finding, Outcome } from './dependency-audit.ts';

const finding = (
	advisoryId: string,
	packageName: string,
	severity: Finding['severity'] = 'moderate',
	project = 'apps/api/PublyApp.Api.csproj',
): Finding => ({
	advisoryId,
	fixedVersion: '>=2.0.0',
	packageName,
	project,
	severity,
});

const findings = (...list: Finding[]): Outcome => ({ findings: list });

const npmPayload = (advisories: Record<string, unknown>): string =>
	JSON.stringify({ advisories, metadata: { vulnerabilities: {} } });

const npmAdvisory = (overrides: Record<string, unknown> = {}) => ({
	github_advisory_id: 'GHSA-aaaa-bbbb-cccc',
	module_name: 'left-package',
	severity: 'moderate',
	patched_versions: '>=2.0.0',
	url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc',
	findings: [{ version: '1.2.3' }],
	...overrides,
});

test('a finding already on the base is inherited, not blocking', () => {
	const comparison = compareAuditFindings(
		findings(finding('A', 'alpha'), finding('B', 'beta')),
		findings(finding('A', 'alpha'), finding('B', 'beta')),
	);
	assert.deepEqual(comparison.blocking, []);
	assert.deepEqual(
		comparison.inherited.map((item) => item.advisoryId),
		['A', 'B'],
	);
});

test('one added finding blocks, the inherited ones only warn', () => {
	const comparison = compareAuditFindings(
		findings(finding('A', 'alpha'), finding('B', 'beta')),
		findings(finding('A', 'alpha')),
	);
	assert.deepEqual(
		comparison.blocking.map((item) => item.advisoryId),
		['B'],
	);
	assert.deepEqual(
		comparison.inherited.map((item) => item.advisoryId),
		['A'],
	);
});

test('one removed finding never blocks', () => {
	const comparison = compareAuditFindings(
		findings(finding('A', 'alpha')),
		findings(finding('A', 'alpha'), finding('B', 'beta')),
	);
	assert.deepEqual(comparison.blocking, []);
	assert.deepEqual(
		comparison.inherited.map((item) => item.advisoryId),
		['A'],
	);
});

test('the same advisory on another package is a different finding', () => {
	const comparison = compareAuditFindings(
		findings(finding('A', 'alpha'), finding('A', 'beta')),
		findings(finding('A', 'alpha')),
	);
	assert.deepEqual(
		comparison.blocking.map((item) => item.packageName),
		['beta'],
	);
});

test('the same NuGet advisory in another project is a new finding (M1)', () => {
	const testsProject = 'apps/api/Tests/PublyApp.Api.Tests.csproj';
	const apiProject = 'apps/api/PublyApp.Api.csproj';
	const comparison = compareAuditFindings(
		findings(finding('A', 'alpha', 'high', apiProject)),
		findings(finding('A', 'alpha', 'high', testsProject)),
	);
	assert.deepEqual(
		comparison.blocking.map((item) => item.project),
		[apiProject],
	);
	assert.equal(comparison.inherited.length, 0);
});

test('a missing or unavailable base blocks every head finding', () => {
	for (const base of [null, { error: 'registry down' } as const]) {
		const comparison = compareAuditFindings(
			findings(finding('A', 'alpha')),
			base,
		);
		assert.deepEqual(
			comparison.blocking.map((item) => item.advisoryId),
			['A'],
		);
		assert.equal(comparison.inherited.length, 0);
	}
});

test('an unavailable or unreadable head fails closed instead of passing', () => {
	assert.throws(
		() => compareAuditFindings({ error: 'registry down' }, null),
		/head audit failed/,
	);
	for (const stdout of ['not json', '{}', '{"advisories": []}', '']) {
		const outcome = parseNpmAudit(stdout);
		assert.ok('error' in outcome);
	}
});

test('npm advisories become findings keyed by advisory id and package', () => {
	const outcome = parseNpmAudit(
		npmPayload({
			'left-package': npmAdvisory(),
			second: npmAdvisory({
				github_advisory_id: '',
				module_name: 'second',
				severity: 'high',
				url: 'https://example.test/advisory',
			}),
		}),
	);
	assert.ok('findings' in outcome);
	if (!('findings' in outcome)) {
		return;
	}
	assert.deepEqual(outcome.findings[0], {
		advisoryId: 'GHSA-aaaa-bbbb-cccc',
		fixedVersion: '>=2.0.0',
		packageName: 'left-package',
		severity: 'moderate',
	});
	assert.equal(
		outcome.findings[1]?.advisoryId,
		'https://example.test/advisory',
	);
	assert.equal(outcome.findings[1]?.severity, 'high');
});

// Captured from `pnpm audit --prod --json` on 2026-12-17 (pnpm 10.13.1):
// two low advisories, exit code 1. Before C1 the level filter ran first, saw
// nothing at moderate and reported a failed audit, blocking every PR and the
// queue on a clean tree.
test('a real low-only pnpm audit (exit 1) is clean at moderate, not a failure', () => {
	const stdout = npmPayload({
		'node-forge': npmAdvisory({
			github_advisory_id: 'GHSA-w73w-hhm4-q25p',
			module_name: 'node-forge',
			patched_versions: '>=1.4.4',
			severity: 'low',
			url: 'https://github.com/advisories/GHSA-w73w-hhm4-q25p',
		}),
		minimatch: npmAdvisory({
			github_advisory_id: 'GHSA-3924-r96c-gp9w',
			module_name: 'minimatch',
			patched_versions: '>=11.0.10',
			severity: 'low',
			url: 'https://github.com/advisories/GHSA-3924-r96c-gp9w',
		}),
	});
	const outcome = npmOutcome(stdout, 1);
	assert.ok('findings' in outcome);
	if (!('findings' in outcome)) {
		return;
	}
	assert.equal(outcome.findings.length, 2);
	assert.deepEqual(atLevel(outcome, 'moderate'), { findings: [] });
	assert.deepEqual(atLevel(outcome, 'critical'), { findings: [] });
});

test('an npm exit code without any advisory is still a failed audit (C1)', () => {
	const outcome = npmOutcome(
		JSON.stringify({ advisories: {}, metadata: {} }),
		1,
	);
	assert.deepEqual(outcome, {
		error: 'npm audit failed without reporting any advisory',
	});
});

test('a pnpm audit service error prints its code and message (D5)', () => {
	const outcome = parseNpmAudit(
		JSON.stringify({
			error: {
				code: 'ERR_PNPM_AUDIT_BAD_RESPONSE',
				message:
					'GET https://registry.npmjs.org: 429 Too Many Requests\nsecond line',
			},
		}),
	);
	assert.deepEqual(outcome, {
		error:
			'npm audit failed: ERR_PNPM_AUDIT_BAD_RESPONSE: GET https://registry.npmjs.org: 429 Too Many Requests',
	});
});

test('the level filters findings; unknown feed severities fail closed', () => {
	const outcome = atLevel(
		findings(finding('A', 'alpha', 'low'), finding('B', 'beta', 'high')),
		'moderate',
	);
	assert.ok('findings' in outcome);
	if (!('findings' in outcome)) {
		return;
	}
	assert.deepEqual(
		outcome.findings.map((item) => item.advisoryId),
		['B'],
	);
	assert.equal(parseLevel(' HIGH '), 'high');
	assert.equal(parseLevel('severe'), null);
	assert.equal(parseLevel(undefined), null);

	const unknown = parseNpmAudit(
		npmPayload({ odd: npmAdvisory({ severity: 'severe' }) }),
	);
	assert.ok('findings' in unknown);
	if (!('findings' in unknown)) {
		return;
	}
	assert.equal(unknown.findings[0]?.severity, 'critical');
});

test('every NuGet advisory keeps its own severity and project', () => {
	const outcome = normalizeNuget([
		{
			advisories: [
				{
					severity: 'Moderate',
					url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc',
				},
				{
					severity: 'High',
					url: 'https://github.com/advisories/GHSA-dddd-eeee-ffff',
				},
			],
			id: 'NuGet.Package',
			project: 'apps/api/PublyApp.Api.csproj',
			version: '1.0.0',
		},
	]);
	assert.ok('findings' in outcome);
	if (!('findings' in outcome)) {
		return;
	}
	assert.equal(outcome.findings.length, 2);
	assert.deepEqual(
		outcome.findings.map((item) => item.severity),
		['moderate', 'high'],
	);
	assert.equal(outcome.findings[0]?.project, 'apps/api/PublyApp.Api.csproj');
	assert.equal(outcome.findings[0]?.fixedVersion, 'unknown');
});

test('a NuGet advisory without a URL fails closed', () => {
	const missing = normalizeNuget([
		{
			advisories: [{ severity: 'High', url: undefined }],
			id: 'NuGet.Package',
			project: 'apps/api/PublyApp.Api.csproj',
			version: '1.0.0',
		},
	]);
	assert.ok('error' in missing);
});

test('only a full 40-hex SHA or HEAD^1 is accepted as a base (D1)', () => {
	assert.deepEqual(resolveBase({}), { status: 'none' });
	assert.deepEqual(resolveBase({ AUDIT_BASE: 'HEAD^1' }), {
		revision: 'HEAD^1',
		status: 'revision',
	});
	assert.deepEqual(resolveBase({ AUDIT_BASE: 'not-a-sha' }), {
		detail: 'AUDIT_BASE is neither a full 40-hex commit SHA nor HEAD^1',
		status: 'invalid',
	});
	assert.deepEqual(
		resolveBase({ AUDIT_BASE: 'abcdef0123456789abcdef0123456789abcdef01' }),
		{
			revision: 'abcdef0123456789abcdef0123456789abcdef01',
			status: 'revision',
		},
	);
});

test('the issue body carries the marker, the table and escaped advisory text', () => {
	const body = renderIssueBody([
		finding('GHSA-aaaa|bbbb\ncccc', '@types/al|pha', 'high'),
	]);
	assert.ok(body.startsWith(ISSUE_MARKER));
	assert.ok(body.includes('| Advisory | Package | Severity | Fixed version |'));
	const row = body.split('\n').find((line) => line.startsWith('| GHSA-'));
	assert.ok(row !== undefined);
	assert.match(row, /GHSA-aaaa\\\|bbbb cccc/);
	assert.match(row, /`@types\/al\\\|pha`/);
	assert.equal(row.split(' | ').length, 4);
});

// N2: gh names bots `app/<slug>`, so the author filter is server-side and the
// fake answers only to that exact filter (an unknown author finds nothing,
// exactly like `gh`). The body marker stays the identity, and the first match
// wins over duplicates.
type FakeGh = { bin: string; log: string; remove: () => void };
const fakeGh = (): FakeGh => {
	const root = mkdtempSync(path.join(os.tmpdir(), 'audit-gh-'));
	const executable = path.join(root, 'gh');
	const log = path.join(root, 'calls.log');
	writeFileSync(
		executable,
		[
			'#!/usr/bin/env node',
			"const fs = require('node:fs');",
			'fs.appendFileSync(process.env.GH_CALL_LOG, process.argv.slice(2).join(" ") + "\\n");',
			'const args = process.argv.slice(2);',
			'if (args[0] === "issue" && args[1] === "list") {',
			'  const at = args.indexOf("--author");',
			'  if (at !== -1 && args[at + 1] === "app/github-actions") process.stdout.write("12\\n34\\n");',
			'}',
			'',
		].join('\n'),
	);
	chmodSync(executable, 0o755);
	return {
		bin: root,
		log,
		remove: () => rmSync(root, { recursive: true, force: true }),
	};
};

test('the daily issue is discovered by its marker, first match, and closed when clean', () => {
	if (process.platform === 'win32') {
		return;
	}
	const fake = fakeGh();
	const previousPath = process.env.PATH;
	const previousLog = process.env.GH_CALL_LOG;
	process.env.PATH = `${fake.bin}${path.delimiter}${previousPath ?? ''}`;
	process.env.GH_CALL_LOG = fake.log;
	try {
		assert.equal(publishIssue([finding('A', 'alpha', 'high')]), 0);
		assert.equal(closeIssue(), 0);
		const calls = readFileSync(fake.log, 'utf8').trim().split('\n');
		assert.equal(calls.length, 4);
		assert.match(
			calls[0] ?? '',
			/^issue list --author app\/github-actions --state open --json number,body --jq /,
		);
		assert.match(
			calls[0] ?? '',
			/contains\("<!-- dependency-audit-daily -->"\)/,
		);
		assert.doesNotMatch(calls[0] ?? '', /github-actions\[bot\]/);
		assert.doesNotMatch(calls[0] ?? '', /--limit/);
		assert.doesNotMatch(calls[0] ?? '', /--label/);
		assert.match(calls[1] ?? '', /^issue edit 12 --title/);
		assert.match(calls[2] ?? '', /^issue list /);
		assert.match(calls[3] ?? '', /^issue close 12 --comment /);
	} finally {
		if (previousPath === undefined) {
			delete process.env.PATH;
		} else {
			process.env.PATH = previousPath;
		}
		if (previousLog === undefined) {
			delete process.env.GH_CALL_LOG;
		} else {
			process.env.GH_CALL_LOG = previousLog;
		}
		fake.remove();
	}
});
