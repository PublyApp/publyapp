import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';

import { isDirectRun } from './is-direct-run.ts';

// The one pinned React Doctor version (CI and `just react-doctor` both go
// through this file). React Doctor exits 0 when a check was skipped (dead-code,
// security, supply-chain, partial lint, --max-duration), so a scan that did not
// finish would pass; this wrapper reads the JSON report and fails on that case.
// Everything else (blocking level, scope) is the caller's arguments, unchanged.
export const reactDoctorVersion = '0.9.23';

export type Report = {
	ok?: boolean;
	error?: unknown;
	skippedProjects?: unknown[];
	projects?: { complete?: boolean; skippedChecks?: unknown[] }[];
	diagnostics?: {
		filePath: string;
		line?: number;
		plugin?: string;
		rule: string;
		severity: string;
		message: string;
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

const run = (): number => {
	const directory = mkdtempSync(join(tmpdir(), 'react-doctor-gate-'));
	const reportPath = join(directory, 'report.json');

	try {
		const child = spawnSync(
			'pnpm',
			[
				'dlx',
				`react-doctor@${reactDoctorVersion}`,
				...process.argv.slice(2),
				'--json',
				'--json-out',
				reportPath,
			],
			{ stdio: ['ignore', 'ignore', 'inherit'] },
		);

		let report: Report | null;
		try {
			report = JSON.parse(readFileSync(reportPath, 'utf8')) as Report | null;
		} catch {
			console.error('React Doctor wrote no readable report: scan not done.');
			return 1;
		}

		for (const d of report?.diagnostics ?? []) {
			console.log(
				`${d.severity} ${d.plugin ?? 'react-doctor'}/${d.rule} ${d.filePath}:${d.line ?? 0} ${d.message}`,
			);
		}

		const reason = incompleteReason(report);

		if (reason !== null) {
			console.error(`React Doctor scan incomplete: ${reason}`);
			return 1;
		}

		return child.status === 0 ? 0 : 1;
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
};

if (isDirectRun(import.meta.url)) {
	process.exitCode = run();
}
