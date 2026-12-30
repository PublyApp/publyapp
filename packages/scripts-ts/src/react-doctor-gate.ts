import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { isDirectRun } from './is-direct-run.ts';

// The one pinned React Doctor version (CI and `just react-doctor` both go
// through this file). React Doctor exits 0 when a check was skipped (dead-code,
// security, supply-chain, partial lint, --max-duration), so a scan that did not
// finish would pass; this wrapper reads the JSON report and fails on that case.
// It always scans from the repository root, so every app is covered whatever
// folder it is called from. Blocking level and scope are the caller's arguments.
const reactDoctorVersion = '0.9.23';

export const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

type Project = {
	complete?: boolean;
	skippedChecks?: unknown[];
	skippedCheckReasons?: Record<string, string>;
	scannedFileCount?: number;
};

export type Report = {
	ok?: boolean;
	error?: { message?: string } | string | null;
	skippedProjects?: unknown[];
	projects?: Project[];
	diagnostics?: {
		filePath: string;
		line?: number;
		plugin?: string;
		rule: string;
		severity: string;
		message: string;
		help?: string;
	}[];
};

/** Why the scan cannot be trusted, or null when it ran to the end. */
export const incompleteReason = (report: Report | null): string | null => {
	if (typeof report !== 'object' || report === null) {
		return 'report is not a JSON object';
	}

	const { ok, error, skippedProjects, projects } = report;

	if (ok !== true || (error !== null && error !== undefined)) {
		return 'report is not ok';
	}

	if (!Array.isArray(projects)) {
		return 'report has no projects list';
	}

	if ((skippedProjects?.length ?? 0) > 0) {
		return `${skippedProjects?.length} project(s) skipped`;
	}

	for (const project of projects) {
		if (project.complete !== true) {
			return 'a project scan is not complete';
		}

		if ((project.skippedChecks?.length ?? 0) > 0) {
			return `skipped checks: ${project.skippedChecks?.join(', ')}`;
		}
	}

	return null;
};

type Outcome = { code: number; stdout: string[]; stderr: string[] };

/** Exit code and the lines to print, from the report and the tool's own exit status. */
export const gateOutcome = (
	report: Report | null,
	childStatus: number | null,
): Outcome => {
	const stdout: string[] = [];
	const stderr: string[] = [];

	for (const d of report?.diagnostics ?? []) {
		stdout.push(
			`${d.severity} ${d.plugin ?? 'react-doctor'}/${d.rule} ${d.filePath}:${d.line ?? 0} ${d.message}${d.help ? ` -- ${d.help}` : ''}`,
		);
	}

	const projects = report?.projects ?? [];
	let files = 0;
	for (const p of projects) {
		files += p.scannedFileCount ?? 0;
	}
	stdout.push(`${projects.length} project(s), ${files} file(s) scanned`);

	const reason = incompleteReason(report);

	if (reason !== null) {
		const error = report?.error;
		stderr.push(
			`React Doctor scan incomplete: ${reason}`,
			...(error
				? [typeof error === 'string' ? error : (error.message ?? '')]
				: []),
			...projects.flatMap((p) => Object.values(p.skippedCheckReasons ?? {})),
		);

		return { code: 1, stdout, stderr };
	}

	return { code: childStatus === 0 ? 0 : 1, stdout, stderr };
};

const severities = new Set(['off', 'warn', 'error']);

/**
 * Problems in doctor.config.json that React Doctor itself only warns about (or
 * drops without a word): unreadable file, misspelt rule, wrong severity.
 */
export const configProblems = (
	text: string | null,
	knownRules: Set<string>,
): string[] => {
	if (text === null) {
		return ['doctor.config.json is missing or unreadable'];
	}

	let config: unknown;
	try {
		config = JSON.parse(text);
	} catch {
		return ['doctor.config.json is not valid JSON'];
	}

	if (typeof config !== 'object' || config === null || Array.isArray(config)) {
		return ['doctor.config.json is not a JSON object'];
	}

	const { rules, ignore } = config as {
		rules?: Record<string, unknown>;
		ignore?: {
			rules?: string[];
			overrides?: { rules?: string[] }[];
		};
	};
	const problems: string[] = [];
	const checkName = (name: string) => {
		if (!knownRules.has(name)) {
			problems.push(`unknown rule "${name}"`);
		}
	};

	for (const [name, severity] of Object.entries(rules ?? {})) {
		checkName(name);

		if (typeof severity !== 'string' || !severities.has(severity)) {
			problems.push(
				`rule "${name}" has invalid severity ${JSON.stringify(severity)}`,
			);
		}
	}

	for (const name of ignore?.rules ?? []) {
		checkName(name);
	}

	for (const override of ignore?.overrides ?? []) {
		for (const name of override.rules ?? []) {
			checkName(name);
		}
	}

	return problems;
};

type Spawned = { status: number | null; report: string | null };
type Spawner = (args: string[], options: { cwd: string }) => Spawned;

const spawnReactDoctor: Spawner = (args, options) => {
	const directory = mkdtempSync(join(tmpdir(), 'react-doctor-gate-'));
	const reportPath = join(directory, 'report.json');

	try {
		const child = spawnSync(
			'pnpm',
			[
				'dlx',
				`react-doctor@${reactDoctorVersion}`,
				...args,
				'--json',
				'--json-out',
				reportPath,
			],
			{ cwd: options.cwd, stdio: ['ignore', 'ignore', 'inherit'] },
		);

		let report: string | null = null;
		try {
			report = readFileSync(reportPath, 'utf8');
		} catch {
			// no report: the gate fails below
		}

		return { status: child.status, report };
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
};

type Deps = {
	spawn: Spawner;
	readConfig: () => string | null;
	listRules: () => Set<string>;
};

const readConfig = (): string | null => {
	try {
		return readFileSync(join(repoRoot, 'doctor.config.json'), 'utf8');
	} catch {
		return null;
	}
};

const listRules = (): Set<string> => {
	const child = spawnSync(
		'pnpm',
		['dlx', `react-doctor@${reactDoctorVersion}`, 'rules', 'list', '--json'],
		{ cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
	);
	const out = child.stdout ?? '';

	try {
		const rules = JSON.parse(out.slice(out.indexOf('['))) as { key: string }[];

		return new Set(rules.map((rule) => rule.key));
	} catch {
		return new Set();
	}
};

export const runGate = (
	args: string[],
	deps: Deps = { spawn: spawnReactDoctor, readConfig, listRules },
): number => {
	const text = deps.readConfig();
	const configIssues = configProblems(
		text,
		text === null ? new Set() : deps.listRules(),
	);

	if (configIssues.length > 0) {
		for (const issue of configIssues) {
			console.error(`React Doctor config: ${issue}`);
		}

		return 1;
	}

	const { status, report: reportText } = deps.spawn(args, { cwd: repoRoot });
	let report: Report | null = null;

	try {
		report =
			reportText === null ? null : (JSON.parse(reportText) as Report | null);
	} catch {
		report = null;
	}

	if (report === null) {
		console.error('React Doctor wrote no readable report: scan not done.');

		return 1;
	}

	const outcome = gateOutcome(report, status);
	for (const line of outcome.stdout) {
		console.log(line);
	}
	for (const line of outcome.stderr) {
		console.error(line);
	}

	return outcome.code;
};

if (isDirectRun(import.meta.url)) {
	process.exitCode = runGate(process.argv.slice(2));
}
