import { execFile, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { isDirectRun } from './is-direct-run.ts';

// The one pinned React Doctor version. The tool exits 0 when a check was skipped and
// only warns about a bad doctor.config.json: this wrapper fails on both.
const dlx = ['dlx', 'react-doctor@0.9.23'];

export const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

type Project = {
	complete?: boolean;
	skippedChecks?: string[];
	skippedCheckReasons?: Record<string, string>;
	scannedFileCount?: number;
};
type Finding = {
	filePath: string;
	line?: number;
	rule: string;
	message: string;
	help?: string;
};

export type Report = {
	ok?: boolean;
	error?: { message?: string } | null;
	skippedProjects?: unknown[];
	projects?: Project[];
	diagnostics?: Finding[];
};

export const gateOutcome = (report: Report | null, status: number | null) => {
	const projects = report?.projects ?? [];
	let files = 0;
	for (const p of projects) {
		files += p.scannedFileCount ?? 0;
	}

	const stdout = (report?.diagnostics ?? []).map(
		(d) =>
			`${d.rule} ${d.filePath}:${d.line ?? 0} ${d.message} -- ${d.help ?? ''}`,
	);
	stdout.push(`${projects.length} project(s), ${files} file(s) scanned`);

	const incomplete =
		report?.ok !== true ||
		!report.projects ||
		report.skippedProjects?.length ||
		projects.some((p) => p.complete !== true || p.skippedChecks?.length);

	if (!incomplete) {
		return { code: status === 0 ? 0 : 1, stdout, stderr: [] };
	}

	const stderr = [
		'React Doctor scan incomplete',
		report?.error?.message,
		...projects.flatMap((p) => Object.values(p.skippedCheckReasons ?? {})),
	];

	return { code: 1, stdout, stderr: stderr.filter(Boolean) as string[] };
};

type Explained = { code?: number; stdout: string; stderr?: string };

// Unknown or retired rule name; throws when the lookup itself failed.
export const ruleProblem = (name: string, r: Explained): string | null => {
	if (`${r.stdout}${r.stderr}`.includes('Unknown rule')) {
		return `unknown rule "${name}"`;
	}

	if (r.code) {
		throw new Error(`could not read the rule names: ${r.stderr?.trim()}`);
	}

	if (JSON.parse(r.stdout).recommendation?.startsWith('Retired:')) {
		return `rule "${name}" is retired by the tool: it runs nothing`;
	}

	return null;
};

const explainRule = (name: string) =>
	promisify(execFile)(
		'pnpm',
		[...dlx, 'rules', 'explain', name, '--json', '--no-telemetry'],
		{
			cwd: repoRoot,
		},
	)
		.catch((error: Explained) => error)
		.then((result) => ruleProblem(name, result));

export const configProblems = async (
	text: string | null,
	extras: string[],
	explain: typeof explainRule,
): Promise<string[]> => {
	const problems = extras.map((f) => `${f} would override doctor.config.json`);
	let config: {
		rules?: Record<string, string>;
		ignore?: Record<string, unknown>;
	};
	try {
		config = JSON.parse(text ?? '');
	} catch {
		return [...problems, 'doctor.config.json is missing or not valid JSON'];
	}

	const { rules = {}, ignore = {}, ...others } = config;
	const { overrides = [], ...otherIgnore } = ignore as {
		overrides?: { rules?: string[] }[];
	};
	for (const key of [...Object.keys(others), ...Object.keys(otherIgnore)]) {
		problems.push(`unknown key "${key}" (only rules and ignore.overrides)`);
	}

	for (const [name, severity] of Object.entries(rules)) {
		if (!['off', 'warn', 'error'].includes(severity)) {
			problems.push(
				`rule "${name}" has invalid severity ${JSON.stringify(severity)}`,
			);
		}
	}

	// The first lookup fills the pnpm cache alone, the rest run in parallel.
	const names = [
		...new Set([
			...Object.keys(rules),
			...overrides.flatMap((o) => o.rules ?? []),
		]),
	];
	const [first, ...rest] = names;
	const found = first
		? [await explain(first), ...(await Promise.all(rest.map(explain)))]
		: [];

	return [...problems, ...found.filter((p) => p !== null)];
};

const scan = (args: string[]) => {
	const child = spawnSync('pnpm', [...dlx, ...args, '--json'], {
		cwd: repoRoot,
		encoding: 'utf8',
		maxBuffer: 256 * 1024 * 1024,
		stdio: ['ignore', 'pipe', 'inherit'],
	});
	let report: Report | null = null;
	try {
		report = JSON.parse(child.stdout) as Report;
	} catch {
		// unreadable: gateOutcome fails on null
	}

	return { status: child.status, report };
};

const readConfigFiles = () => {
	const files = readdirSync(repoRoot).filter((f) =>
		f.startsWith('doctor.config.'),
	);
	const text = files.includes('doctor.config.json')
		? readFileSync(join(repoRoot, 'doctor.config.json'), 'utf8')
		: null;

	return { text, extras: files.filter((f) => f !== 'doctor.config.json') };
};

export const runGate = async (
	args: string[],
	deps = { scan, explain: explainRule, readConfigFiles },
): Promise<number> => {
	const { text, extras } = deps.readConfigFiles();
	const problems = await configProblems(text, extras, deps.explain).catch(
		(error) => [String(error)],
	);

	if (problems.length > 0) {
		console.error(problems.map((p) => `React Doctor config: ${p}`).join('\n'));

		return 1;
	}

	const { status, report } = deps.scan(args);
	const outcome = gateOutcome(report, status);
	console.log(outcome.stdout.join('\n'));
	process.stderr.write(outcome.stderr.map((l) => `${l}\n`).join(''));

	return outcome.code;
};

if (isDirectRun(import.meta.url)) {
	process.exitCode = await runGate(process.argv.slice(2));
}
