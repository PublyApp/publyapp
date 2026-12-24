import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { isDirectRun } from './is-direct-run.ts';
import { isRecord } from './json-value.ts';
import type { JsonValue } from './json-value.ts';
import { runAudit } from './npm-audit-runner.ts';
import { runNugetAuditTree } from './nuget-audit.ts';
import type { Vulnerability } from './nuget-audit.ts';

const LEVELS = ['info', 'low', 'moderate', 'high', 'critical'] as const;
export type Level = (typeof LEVELS)[number];
export type Finding = {
	advisoryId: string;
	fixedVersion: string;
	packageName: string;
	severity: Level;
};
export type Outcome = { error: string } | { findings: Finding[] };
const rank = (level: Level): number => LEVELS.indexOf(level);
const keyOf = (finding: Finding): string =>
	[finding.advisoryId, finding.packageName].join('\0');
export const parseLevel = (value?: string): Level | null =>
	LEVELS.find((level) => level === value?.trim().toLowerCase()) ?? null;
const toLevel = (value: string): Level => parseLevel(value) ?? 'critical';
export const atLevel = (outcome: Outcome, level: Level): Outcome => {
	if (!('findings' in outcome)) {
		return outcome;
	}
	const findings = outcome.findings.filter(
		(f) => rank(f.severity) >= rank(level),
	);
	return { findings };
};
const text = (value: JsonValue | undefined): string =>
	typeof value === 'string' ? value : '';
const GHSA_PATTERN = /GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}/i;
const advisoryIdFromUrl = (value: string): string =>
	GHSA_PATTERN.exec(value)?.[0] ?? value.trim();
export const parseNpmAudit = (stdout: string): Outcome => {
	let parsed: JsonValue;
	try {
		parsed = JSON.parse(stdout);
	} catch {
		return { error: 'npm audit output is not JSON' };
	}
	if (!isRecord(parsed) || !isRecord(parsed.advisories)) {
		return { error: 'npm audit JSON has no advisories object' };
	}
	const findings: Finding[] = [];
	for (const [key, raw] of Object.entries(parsed.advisories)) {
		if (!isRecord(raw)) {
			return { error: `advisory ${key} is not an object` };
		}
		const advisoryId =
			text(raw.github_advisory_id) ||
			advisoryIdFromUrl(text(raw.url)) ||
			text(raw.id);
		if (advisoryId.length === 0) {
			return { error: `advisory ${key} has no id` };
		}
		findings.push({
			advisoryId,
			fixedVersion: text(raw.patched_versions) || 'unknown',
			packageName: text(raw.module_name) || key,
			severity: toLevel(text(raw.severity)),
		});
	}
	return { findings };
};
export const normalizeNuget = (vulnerabilities: Vulnerability[]): Outcome => {
	const findings: Finding[] = [];
	for (const vulnerability of vulnerabilities) {
		const packageName = vulnerability.id ?? '';
		const urls = vulnerability.advisories.filter(
			(url): url is string => typeof url === 'string' && url.length > 0,
		);
		if (packageName.length === 0 || urls.length === 0) {
			return { error: `NuGet package ${packageName} has no advisory URL` };
		}
		const severity =
			vulnerability.severity
				.split(',')
				.map(toLevel)
				.sort((left, right) => rank(right) - rank(left))[0] ?? 'critical';
		for (const url of urls) {
			findings.push({
				advisoryId: advisoryIdFromUrl(url),
				fixedVersion: 'unknown',
				packageName,
				severity,
			});
		}
	}
	return { findings };
};
export const compareAuditFindings = (head: Outcome, base: Outcome | null) => {
	if (!('findings' in head)) {
		throw new Error(`head audit failed: ${head.error}`);
	}
	const known =
		base !== null && 'findings' in base
			? new Set(base.findings.map(keyOf))
			: null;
	const onBase = (finding: Finding): boolean =>
		known?.has(keyOf(finding)) === true;
	return {
		blocking: head.findings.filter((finding) => !onBase(finding)),
		inherited: head.findings.filter(onBase),
	};
};
// AUDIT_BASE_SHA is untrusted event data; absent on a develop push.
export const resolveBase = (
	environment: Record<string, string | undefined>,
) => {
	const raw = environment.AUDIT_BASE_SHA?.trim() ?? '';
	if (raw === '') {
		return { status: 'none' as const };
	}
	if (!/^[0-9a-f]{40}$/i.test(raw)) {
		return {
			detail: 'AUDIT_BASE_SHA is not a full 40-hex commit SHA',
			status: 'invalid' as const,
		};
	}
	return { sha: raw.toLowerCase(), status: 'sha' as const };
};
const git = (cwd: string, args: string[]) =>
	spawnSync('git', args, {
		cwd,
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	});
// The base is detached in the OS temp dir, never over the working tree.
const createWorktree = (sha: string, cwd: string) => {
	const directory = mkdtempSync(path.join(os.tmpdir(), 'publyapp-audit-base-'));
	const target = path.join(directory, 'tree');
	const added = git(cwd, [
		'worktree',
		'add',
		'--detach',
		'--force',
		target,
		sha,
	]);
	if (added.status !== 0) {
		rmSync(directory, { recursive: true, force: true });
		return null;
	}
	return {
		path: target,
		cleanup: () => {
			git(cwd, ['worktree', 'remove', '--force', target]);
			rmSync(directory, { recursive: true, force: true });
		},
	};
};
type AuditName = 'npm-dev' | 'npm-prod' | 'nuget';
const outcomeOf = async (
	name: AuditName,
	level: Level,
	cwd: string,
): Promise<Outcome> => {
	if (name === 'nuget') {
		const result = runNugetAuditTree(cwd);
		if (result.errors.length > 0) {
			return { error: result.errors.join('; ') };
		}
		return atLevel(normalizeNuget(result.vulnerabilities), level);
	}
	const graph = name === 'npm-dev' ? 'dev' : 'prod';
	const result = await runAudit({ auditLevel: level, cwd, graph, json: true });
	if (result.status === 'unavailable' || result.status === 'lockfile-missing') {
		return { error: `${graph} audit is ${result.status}` };
	}
	const parsed = atLevel(parseNpmAudit(result.stdout), level);
	if (
		'findings' in parsed &&
		parsed.findings.length === 0 &&
		result.exitCode !== 0
	) {
		return { error: 'npm audit failed without reporting any advisory' };
	}
	return parsed;
};
const ids = (findings: Finding[]): string =>
	findings
		.map((f) => `${f.packageName} ${f.advisoryId} (${f.severity})`)
		.join('; ');
// GitHub annotation; escape `%`, CR, LF so advisory text cannot forge a command.
const escape = (value: string): string =>
	value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const warning = (message: string): void => {
	console.log(`::warning::${escape(message)}`);
};
const override = (count: number): boolean => {
	if (
		(process.env.AUDIT_ALLOW_FINDINGS ?? '').trim().toLowerCase() !== 'true'
	) {
		return false;
	}
	warning(
		`AUDIT_ALLOW_FINDINGS=true: ${count} advisory(ies) do not stop this run (owner override).`,
	);
	return true;
};
const auditBase = async (
	name: AuditName,
	level: Level,
	cwd: string,
): Promise<Outcome | null> => {
	const base = resolveBase(process.env);
	if (base.status !== 'sha') {
		if (base.status === 'invalid') {
			warning(`${base.detail}: every head finding blocks.`);
		}
		return null;
	}
	const tree = createWorktree(base.sha, cwd);
	if (tree === null) {
		warning(`base ${base.sha} is unreadable: every head finding blocks.`);
		return null;
	}
	try {
		const outcome = await outcomeOf(name, level, tree.path);
		if ('findings' in outcome) {
			return outcome;
		}
		warning('the base audit failed: every head finding blocks.');
		return null;
	} finally {
		tree.cleanup();
	}
};
const compare = async (name: AuditName, level: Level): Promise<number> => {
	try {
		const head = await outcomeOf(name, level, process.cwd());
		const comparison = compareAuditFindings(
			head,
			await auditBase(name, level, process.cwd()),
		);
		const { blocking, inherited } = comparison;
		if (inherited.length > 0) {
			warning(`${name}: already on the base: ${ids(inherited)}`);
		}
		if (blocking.length > 0) {
			console.error(`${name}: new: ${escape(ids(blocking))}`);
		}
		console.log(`${name}: ${blocking.length} new / ${inherited.length} old.`);
		if (blocking.length === 0) {
			return 0;
		}
		return override(blocking.length) ? 0 : 1;
	} catch (error) {
		// An override covers a finding, never an audit that could not run.
		console.error(error instanceof Error ? error.message : String(error));
		return 1;
	}
};
const DAILY_AUDITS: readonly AuditName[] = ['npm-dev', 'npm-prod', 'nuget'];
export const ISSUE_MARKER = '<!-- dependency-audit-daily -->';
const ISSUE_TITLE = 'Dependency security advisories on develop';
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
				`| ${cell(finding.advisoryId)} | ${cell(finding.packageName)} | ${
					finding.severity
				} | ${cell(finding.fixedVersion)} |`,
		),
		'',
	].join('\n');
const publishIssue = (bodyPath: string): number => {
	const gh = (args: string[]) =>
		spawnSync('gh', args, {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe'],
		});
	const listed = gh([
		'issue',
		'list',
		'--label',
		'P0',
		'--json',
		'number,body',
		'--jq',
		`.[] | select(.body | contains("${ISSUE_MARKER}")) | .number`,
	]);
	if (listed.status !== 0) {
		throw new Error(`gh issue list failed: ${listed.stderr.trim()}`);
	}
	const number = listed.stdout.trim();
	if (number.length > 0 && !/^\d+$/.test(number)) {
		throw new Error(`gh issue list returned an invalid number: ${number}`);
	}
	const write = [
		'issue',
		number.length > 0 ? 'edit' : 'create',
		...(number.length > 0 ? [number] : []),
		'--title',
		ISSUE_TITLE,
		'--body-file',
		bodyPath,
		...(number.length > 0 ? [] : ['--label', 'P0']),
	];
	const written = gh(write);
	if (written.status !== 0) {
		throw new Error(`gh issue write failed: ${written.stderr.trim()}`);
	}
	const result = number.length > 0 ? `issue #${number}` : written.stdout.trim();
	console.log(`daily audit: ${result}`);
	return 0;
};
const daily = async (): Promise<number> => {
	try {
		const outcomes = await Promise.all(
			DAILY_AUDITS.map((name) => outcomeOf(name, 'moderate', process.cwd())),
		);
		const findings = outcomes.flatMap((outcome) => {
			if (!('findings' in outcome)) {
				throw new Error(outcome.error);
			}
			return outcome.findings;
		});
		if (findings.length === 0) {
			console.log('daily audit: no advisory at level moderate.');
			return 0;
		}
		const unique = [
			...new Map(findings.map((finding) => [keyOf(finding), finding])).values(),
		];
		const directory = mkdtempSync(path.join(os.tmpdir(), 'audit-issue-'));
		try {
			const bodyPath = path.join(directory, 'body.md');
			// The body goes through a file: advisory text never reaches a shell.
			writeFileSync(bodyPath, renderIssueBody(unique));
			return publishIssue(bodyPath);
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		return 1;
	}
};
const parseAuditName = (value: string | undefined): AuditName | null =>
	value === 'npm-dev' || value === 'npm-prod' || value === 'nuget'
		? value
		: null;
const main = async (): Promise<number> => {
	const [mode, argument, levelArgument] = process.argv.slice(2);
	if (mode === 'compare') {
		const name = parseAuditName(argument);
		const level = parseLevel(levelArgument ?? 'moderate');
		return name === null || level === null ? 2 : compare(name, level);
	}
	return mode === 'daily' ? daily() : 2;
};
if (isDirectRun(import.meta.url)) {
	void main().then((code) => {
		process.exitCode = code;
	});
}
