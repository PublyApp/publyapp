import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { closeIssue, publishIssue } from './dependency-audit-issue.ts';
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
	project?: string;
	severity: Level;
};
export type Outcome = { error: string } | { findings: Finding[] };
const rank = (level: Level): number => LEVELS.indexOf(level);
const keyOf = (finding: Finding): string =>
	[finding.advisoryId, finding.packageName, finding.project ?? ''].join('\0');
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
const firstLine = (value: string): string =>
	value
		.split(/\r?\n/)
		.find((line) => line.trim().length > 0)
		?.trim() ?? '';
const GHSA_PATTERN = /GHSA-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}/i;
const advisoryIdFromUrl = (value: string): string =>
	GHSA_PATTERN.exec(value)?.[0] ?? value.trim();
// pnpm audit --json puts a service error in `error{}` on stdout.
const jsonError = (value: JsonValue | undefined): string => {
	if (!isRecord(value)) {
		return '';
	}
	return [text(value.code), firstLine(text(value.message))]
		.filter((part) => part.length > 0)
		.join(': ');
};
export const parseNpmAudit = (stdout: string): Outcome => {
	let parsed: JsonValue;
	try {
		parsed = JSON.parse(stdout);
	} catch {
		return { error: 'npm audit output is not JSON' };
	}
	if (!isRecord(parsed) || !isRecord(parsed.advisories)) {
		const detail = isRecord(parsed) ? jsonError(parsed.error) : '';
		return {
			error:
				detail === ''
					? 'npm audit JSON has no advisories object'
					: `npm audit failed: ${detail}`,
		};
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
// pnpm exits 1 as soon as ANY advisory exists, even below --audit-level. The
// level filter therefore runs after this check, never before it (C1, #2923).
export const npmOutcome = (stdout: string, exitCode: number): Outcome => {
	const parsed = parseNpmAudit(stdout);
	if (!('findings' in parsed)) {
		return parsed;
	}
	if (parsed.findings.length === 0 && exitCode !== 0) {
		return { error: 'npm audit failed without reporting any advisory' };
	}
	return parsed;
};
export const normalizeNuget = (vulnerabilities: Vulnerability[]): Outcome => {
	const findings: Finding[] = [];
	for (const vulnerability of vulnerabilities) {
		const packageName = vulnerability.id ?? '';
		if (packageName.length === 0 || vulnerability.advisories.length === 0) {
			return { error: `NuGet package ${packageName} has no advisory` };
		}
		for (const advisory of vulnerability.advisories) {
			const url = advisory.url ?? '';
			if (url.length === 0) {
				return { error: `NuGet package ${packageName} has no advisory URL` };
			}
			findings.push({
				advisoryId: advisoryIdFromUrl(url),
				fixedVersion: 'unknown',
				packageName,
				project: vulnerability.project,
				severity: toLevel(advisory.severity),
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
// AUDIT_BASE is untrusted event data: a full commit SHA, or the exact
// `HEAD^1` first parent of a pull_request merge checkout.
export const resolveBase = (
	environment: Record<string, string | undefined>,
) => {
	const raw = environment.AUDIT_BASE?.trim() ?? '';
	if (raw === '') {
		return { status: 'none' as const };
	}
	if (raw === 'HEAD^1') {
		return { revision: raw, status: 'revision' as const };
	}
	if (!/^[0-9a-f]{40}$/i.test(raw)) {
		return {
			detail: 'AUDIT_BASE is neither a full 40-hex commit SHA nor HEAD^1',
			status: 'invalid' as const,
		};
	}
	return { revision: raw.toLowerCase(), status: 'revision' as const };
};
const git = (cwd: string, args: string[]) =>
	spawnSync('git', args, {
		cwd,
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	});
// The base is detached in the OS temp dir, never over the working tree.
const createWorktree = (revision: string, cwd: string) => {
	const directory = mkdtempSync(path.join(os.tmpdir(), 'publyapp-audit-base-'));
	const target = path.join(directory, 'tree');
	const added = git(cwd, [
		'worktree',
		'add',
		'--detach',
		'--force',
		target,
		revision,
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
type AuditName = 'npm-dev' | 'npm-prod' | 'nuget' | 'nuget-shipped';
// Only the API project is shipped: the analyzer and script projects are
// build-time (the Dockerfile copies them, but their packages never run).
const SHIPPED_PROJECTS = ['apps/api/PublyApp.Api.csproj'] as const;
const outcomeOf = async (
	name: AuditName,
	level: Level,
	cwd: string,
): Promise<Outcome> => {
	if (name === 'nuget' || name === 'nuget-shipped') {
		const result = runNugetAuditTree(
			cwd,
			name === 'nuget-shipped' ? { projects: SHIPPED_PROJECTS } : {},
		);
		if (result.errors.length > 0) {
			return { error: result.errors.join('; ') };
		}
		return atLevel(normalizeNuget(result.vulnerabilities), level);
	}
	const graph = name === 'npm-dev' ? 'dev' : 'prod';
	const result = await runAudit({ auditLevel: level, cwd, graph, json: true });
	if (result.status === 'unavailable' || result.status === 'lockfile-missing') {
		const reason = firstLine(result.stderr) || firstLine(result.stdout);
		return {
			error:
				reason === ''
					? `${graph} audit is ${result.status}`
					: `${graph} audit is ${result.status}: ${reason}`,
		};
	}
	return atLevel(npmOutcome(result.stdout, result.exitCode), level);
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
const auditBase = async (
	name: AuditName,
	level: Level,
	cwd: string,
): Promise<Outcome | null> => {
	const base = resolveBase(process.env);
	if (base.status !== 'revision') {
		if (base.status === 'invalid') {
			warning(`${base.detail}: every head finding blocks.`);
		}
		return null;
	}
	const tree = createWorktree(base.revision, cwd);
	if (tree === null) {
		warning(`base ${base.revision} is unreadable: every head finding blocks.`);
		return null;
	}
	try {
		const outcome = await outcomeOf(name, level, tree.path);
		if ('findings' in outcome) {
			return outcome;
		}
		warning(
			`the base audit failed (${outcome.error}): every head finding blocks.`,
		);
		return null;
	} finally {
		tree.cleanup();
	}
};
const compare = async (name: AuditName, level: Level): Promise<number> => {
	try {
		const head = await outcomeOf(name, level, process.cwd());
		if (!('findings' in head)) {
			throw new Error(`head audit failed: ${head.error}`);
		}
		// A clean head has no new finding, so the base audit would prove nothing.
		const base =
			head.findings.length === 0
				? null
				: await auditBase(name, level, process.cwd());
		const { blocking, inherited } = compareAuditFindings(head, base);
		if (inherited.length > 0) {
			warning(`${name}: already on the base: ${ids(inherited)}`);
		}
		if (blocking.length > 0) {
			console.error(`${name}: new: ${escape(ids(blocking))}`);
		}
		console.log(`${name}: ${blocking.length} new / ${inherited.length} old.`);
		return blocking.length === 0 ? 0 : 1;
	} catch (error) {
		// A manual waive is a skipped audit job, never a hidden finding: the
		// script itself has no override and an audit that could not run fails.
		console.error(error instanceof Error ? error.message : String(error));
		return 1;
	}
};
const DAILY_AUDITS: readonly AuditName[] = ['npm-dev', 'npm-prod', 'nuget'];
const daily = async (): Promise<number> => {
	try {
		const findings: Finding[] = [];
		// Sequential on purpose: runNugetAuditTree is synchronous, and running
		// it beside the npm audits let its timer fire on a finished npm child.
		for (const name of DAILY_AUDITS) {
			const outcome = await outcomeOf(name, 'moderate', process.cwd());
			if (!('findings' in outcome)) {
				throw new Error(outcome.error);
			}
			findings.push(...outcome.findings);
		}
		if (findings.length === 0) {
			return closeIssue();
		}
		const unique = [
			...new Map(
				findings.map((finding) => [
					[finding.advisoryId, finding.packageName].join('\0'),
					finding,
				]),
			).values(),
		];
		return publishIssue(unique);
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		return 1;
	}
};
const parseAuditName = (value: string | undefined): AuditName | null =>
	value === 'npm-dev' ||
	value === 'npm-prod' ||
	value === 'nuget' ||
	value === 'nuget-shipped'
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
