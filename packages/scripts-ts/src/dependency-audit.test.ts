import assert from 'node:assert/strict';

import { test } from 'vitest';

import {
	atLevel,
	compareAuditFindings,
	ISSUE_MARKER,
	normalizeNuget,
	parseLevel,
	parseNpmAudit,
	renderIssueBody,
	resolveBase,
} from './dependency-audit.ts';
import type { Finding, Outcome } from './dependency-audit.ts';

const finding = (
	advisoryId: string,
	packageName: string,
	severity: Finding['severity'] = 'moderate',
): Finding => ({ advisoryId, fixedVersion: '>=2.0.0', packageName, severity });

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

test('NuGet vulnerabilities become findings, and a missing URL fails closed', () => {
	const outcome = normalizeNuget([
		{
			advisories: [
				'https://github.com/advisories/GHSA-aaaa-bbbb-cccc',
				'https://github.com/advisories/GHSA-dddd-eeee-ffff',
			],
			id: 'NuGet.Package',
			project: 'A.csproj',
			severity: 'Moderate, High',
			version: '1.0.0',
		},
	]);
	assert.ok('findings' in outcome);
	if (!('findings' in outcome)) {
		return;
	}
	assert.equal(outcome.findings.length, 2);
	assert.equal(outcome.findings[0]?.severity, 'high');
	assert.equal(outcome.findings[0]?.fixedVersion, 'unknown');

	const missing = normalizeNuget([
		{
			advisories: [undefined],
			id: 'NuGet.Package',
			project: 'A.csproj',
			severity: 'High',
			version: '1.0.0',
		},
	]);
	assert.ok('error' in missing);
});

test('only full 40-hex commit SHAs are accepted as a base', () => {
	assert.deepEqual(resolveBase({}), { status: 'none' });
	assert.deepEqual(resolveBase({ AUDIT_BASE_SHA: 'not-a-sha' }), {
		detail: 'AUDIT_BASE_SHA is not a full 40-hex commit SHA',
		status: 'invalid',
	});
	assert.deepEqual(
		resolveBase({ AUDIT_BASE_SHA: 'ABCDEF0123456789ABCDEF0123456789ABCDEF01' }),
		{
			sha: 'abcdef0123456789abcdef0123456789abcdef01',
			status: 'sha',
		},
	);
});

test('the issue body carries the marker, the table and escaped advisory text', () => {
	const body = renderIssueBody([
		finding('GHSA-aaaa|bbbb\ncccc', 'al`pha|beta', 'high'),
	]);
	assert.ok(body.startsWith(ISSUE_MARKER));
	assert.ok(body.includes('| Advisory | Package | Severity | Fixed version |'));
	const row = body.split('\n').find((line) => line.startsWith('| GHSA-'));
	assert.ok(row !== undefined);
	assert.match(row, /GHSA-aaaa\\\|bbbb cccc/);
	assert.match(row, /al`pha\\\|beta/);
	assert.equal(row.split(' | ').length, 4);
});
