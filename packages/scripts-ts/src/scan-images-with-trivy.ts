import process from 'node:process';

import { execRun, type CommandResult, type Run } from './ci-e2e-image-trust.ts';
import { isDirectRun } from './is-direct-run.ts';
import { repoRoot } from './repo-root.ts';

// Scans one runtime image with Trivy, from the official image pinned by
// digest. This replaces the Trivy GitHub Action: the actions-pins guard
// resolves every action tag through the GitHub API, and the aquasecurity org's
// IP allow list makes that API return 403 from GitHub runners, so the guard
// can never certify that action. A pinned container image needs no API lookup
// and no `uses:` line.
//
// Invoked once per image by ci.yml::e2e-build and trivy-weekly.yml, which
// each keep one step per image so the ci-lane-result step ids stay unchanged.
//
// One scan per image writes a JSON report; the SARIF report (uploaded as an
// artifact) and the human-readable table (read in the job log) are converted
// from it with `trivy convert`, which needs no vulnerability database. The
// named cache volume lets the three image steps of a job share one database
// download.
const trivyImage =
	'aquasec/trivy:0.76.2@sha256:8f6bb947dbc528902e11f2f5be52f7b519f6a39d5d148f41166f2040499768fb';

export const TRIVY_SERVICES = ['api', 'migrate', 'front'] as const;
export type TrivyService = (typeof TRIVY_SERVICES)[number];

export type TrivyScan = {
	service: TrivyService;
	imageRef: string;
	/** Directory bind-mounted at /work: the SARIF report lands here. */
	workspace: string;
};

const cacheVolume = 'publyapp-trivy-cache:/root/.cache/trivy';

/**
 * The `docker run <trivy> …` argv. Every value is its own argv element: no
 * shell ever parses an image reference or a path.
 */
export const trivyArgs = (workspace: string, args: string[]): string[] => [
	'run',
	'--rm',
	'-v',
	'/var/run/docker.sock:/var/run/docker.sock',
	'-v',
	cacheVolume,
	'-v',
	`${workspace}:/work`,
	'-w',
	'/work',
	trivyImage,
	...args,
];

export const jsonReportPath = (service: TrivyService): string =>
	`trivy-${service}.json`;

export const sarifReportPath = (service: TrivyService): string =>
	`trivy-${service}.sarif`;

export const scanArgs = ({
	service,
	imageRef,
	workspace,
}: TrivyScan): string[] =>
	trivyArgs(workspace, [
		'image',
		'--severity',
		'HIGH,CRITICAL',
		'--ignore-unfixed',
		'--pkg-types',
		'os,library',
		'--exit-code',
		'1',
		'--format',
		'json',
		'--output',
		jsonReportPath(service),
		'--quiet',
		imageRef,
	]);

export const sarifArgs = ({ service, workspace }: TrivyScan): string[] =>
	trivyArgs(workspace, [
		'convert',
		'--format',
		'sarif',
		'--output',
		sarifReportPath(service),
		jsonReportPath(service),
	]);

export const tableArgs = ({ service, workspace }: TrivyScan): string[] =>
	trivyArgs(workspace, [
		'convert',
		'--format',
		'table',
		jsonReportPath(service),
	]);

const emit = ({ stdout, stderr }: CommandResult): void => {
	if (stdout !== '') {
		process.stdout.write(stdout);
	}
	if (stderr !== '') {
		process.stderr.write(stderr);
	}
};

/** Scans one image and returns the exit code the step must fail with. */
export const scanImage = (scan: TrivyScan, run: Run): number => {
	const statuses = [scanArgs, sarifArgs, tableArgs].map((args) => {
		const result = run('docker', args(scan));
		emit(result);
		return result.status;
	});

	// The scan's own status (1 = findings) wins; a failed conversion still
	// fails the step, because a missing report must not pass silently.
	return statuses.find((status) => status !== 0) ?? 0;
};

const isService = (value: string | undefined): value is TrivyService =>
	TRIVY_SERVICES.some((service) => service === value);

const main = (run: Run): void => {
	const [service, imageRef] = process.argv.slice(2);

	if (!isService(service) || imageRef === undefined || imageRef === '') {
		throw new Error(
			`usage: scan-images-with-trivy.ts <${TRIVY_SERVICES.join('|')}> <image-ref>`,
		);
	}

	// exitCode, not exit(): exit() can cut the table still flushing to the pipe.
	process.exitCode = scanImage(
		{ service, imageRef, workspace: repoRoot() },
		run,
	);
};

if (isDirectRun(import.meta.url)) {
	main(execRun);
}
