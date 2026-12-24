import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { Finding } from './dependency-audit.ts';

export const ISSUE_MARKER = '<!-- dependency-audit-daily -->';
const ISSUE_TITLE = 'Dependency security advisories on develop';
const firstLine = (value: string): string =>
	value
		.split(/\r?\n/)
		.find((line) => line.trim().length > 0)
		?.trim() ?? '';
const cell = (value: string): string =>
	value
		.replaceAll('\\', '\\\\')
		.replaceAll('|', '\\|')
		.replaceAll(/\r?\n/g, ' ');
export const renderIssueBody = (findings: Finding[]): string =>
	[
		ISSUE_MARKER,
		'',
		'## Security advisories in the develop dependency graph',
		'',
		'| Advisory | Package | Severity | Fixed version |',
		'| --- | --- | --- | --- |',
		...findings.map(
			(finding) =>
				`| ${cell(finding.advisoryId)} | \`${cell(finding.packageName)}\` | ${
					finding.severity
				} | ${cell(finding.fixedVersion)} |`,
		),
		'',
	].join('\n');
const gh = (args: string[]) =>
	spawnSync('gh', args, {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	});
// The marker is authoritative, never a label: a relabelled issue must still
// be found. The bot-author filter keeps a forged marker out, `--limit` lifts
// the default 30-item window, and the first match wins over duplicates.
const findIssue = (): string => {
	const listed = gh([
		'issue',
		'list',
		'--state',
		'open',
		'--limit',
		'100',
		'--json',
		'number,body,author',
		'--jq',
		`.[] | select(.body | contains("${ISSUE_MARKER}")) | select(.author.login == "github-actions[bot]") | .number`,
	]);
	if (listed.status !== 0) {
		throw new Error(`gh issue list failed: ${listed.stderr.trim()}`);
	}
	const number = firstLine(listed.stdout);
	if (number.length > 0 && !/^\d+$/.test(number)) {
		throw new Error(`gh issue list returned an invalid number: ${number}`);
	}
	return number;
};
const writeIssue = (bodyPath: string): number => {
	const number = findIssue();
	const written = gh([
		'issue',
		number.length > 0 ? 'edit' : 'create',
		...(number.length > 0 ? [number] : []),
		'--title',
		ISSUE_TITLE,
		'--body-file',
		bodyPath,
		...(number.length > 0 ? [] : ['--label', 'P0']),
	]);
	if (written.status !== 0) {
		throw new Error(`gh issue write failed: ${written.stderr.trim()}`);
	}
	const result = number.length > 0 ? `issue #${number}` : written.stdout.trim();
	console.log(`daily audit: ${result}`);
	return 0;
};
export const publishIssue = (findings: Finding[]): number => {
	const directory = mkdtempSync(path.join(os.tmpdir(), 'audit-issue-'));
	try {
		const bodyPath = path.join(directory, 'body.md');
		// The body goes through a file: advisory text never reaches a shell.
		writeFileSync(bodyPath, renderIssueBody(findings));
		return writeIssue(bodyPath);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
};
export const closeIssue = (): number => {
	const number = findIssue();
	if (number.length === 0) {
		console.log('daily audit: no advisory at level moderate.');
		return 0;
	}
	const closed = gh([
		'issue',
		'close',
		number,
		'--comment',
		'All advisories at level moderate or above are fixed on develop.',
	]);
	if (closed.status !== 0) {
		throw new Error(`gh issue close failed: ${closed.stderr.trim()}`);
	}
	console.log(`daily audit: issue #${number} closed, no advisory left.`);
	return 0;
};
