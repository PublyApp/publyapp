import { describe, expect, test } from 'vitest';

import type { CommandResult, Run } from './ci-e2e-image-trust.ts';
import {
	TRIVY_SERVICES,
	jsonReportPath,
	sarifArgs,
	sarifReportPath,
	scanArgs,
	scanImage,
	tableArgs,
	type TrivyService,
} from './scan-images-with-trivy.ts';

const workspace = '/workspace';
const imageRef = 'ghcr.io/publyapp/publyapp-e2e-api:tree-abc';
const trivyImagePattern = /^aquasec\/trivy:0\.76\.2@sha256:[0-9a-f]{64}$/;

const ok = (): CommandResult => ({ status: 0, stdout: '', stderr: '' });

const recordingRun = (statuses: number[]) => {
	const calls: string[][] = [];
	const run: Run = (command, args) => {
		calls.push([command, ...args]);
		return { ...ok(), status: statuses[calls.length - 1] ?? 0 };
	};
	return { run, calls };
};

const dockerPrefix = [
	'run',
	'--rm',
	'-v',
	'/var/run/docker.sock:/var/run/docker.sock',
	'-v',
	'publyapp-trivy-cache:/root/.cache/trivy',
	'-v',
	`${workspace}:/work`,
	'-w',
	'/work',
];

describe('trivy scan arguments', () => {
	test.each(TRIVY_SERVICES)(
		'%s scans once with the digest-pinned image into a JSON report',
		(service: TrivyService) => {
			const args = scanArgs({ service, imageRef, workspace });

			expect(args.slice(0, dockerPrefix.length)).toEqual(dockerPrefix);
			expect(args[dockerPrefix.length]).toMatch(trivyImagePattern);
			expect(args.slice(dockerPrefix.length + 1)).toEqual([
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
				`trivy-${service}.json`,
				'--quiet',
				imageRef,
			]);
		},
	);

	test('SARIF and table reports are converted from the JSON report', () => {
		const scan = { service: 'front' as const, imageRef, workspace };
		const tail = (args: string[]) => args.slice(dockerPrefix.length + 1);

		expect(tail(sarifArgs(scan))).toEqual([
			'convert',
			'--format',
			'sarif',
			'--output',
			sarifReportPath('front'),
			jsonReportPath('front'),
		]);
		expect(tail(tableArgs(scan))).toEqual([
			'convert',
			'--format',
			'table',
			jsonReportPath('front'),
		]);
		expect(sarifReportPath('front')).toBe('trivy-front.sarif');
	});

	test('an image reference is one argv element, never a shell string', () => {
		const hostile = 'example/api:1; rm -rf / #$(id) `id` "quoted"';
		const args = scanArgs({ service: 'api', imageRef: hostile, workspace });

		expect(args.at(-1)).toBe(hostile);
		expect(args.filter((arg) => arg.includes('rm -rf'))).toEqual([hostile]);
	});
});

describe('trivy scan exit code', () => {
	test('propagates the scan failure (findings)', () => {
		const { run } = recordingRun([1, 0, 0]);

		expect(scanImage({ service: 'front', imageRef, workspace }, run)).toBe(1);
	});

	test('propagates a conversion failure', () => {
		const { run } = recordingRun([0, 0, 1]);

		expect(scanImage({ service: 'front', imageRef, workspace }, run)).toBe(1);
	});

	test('the first failure wins', () => {
		const { run } = recordingRun([125, 1, 1]);

		expect(scanImage({ service: 'migrate', imageRef, workspace }, run)).toBe(
			125,
		);
	});

	test('returns zero when the scan and both conversions are clean', () => {
		const { run } = recordingRun([0, 0, 0]);

		expect(scanImage({ service: 'api', imageRef, workspace }, run)).toBe(0);
	});

	test('still converts both reports when the scan found vulnerabilities', () => {
		const { run, calls } = recordingRun([1, 0, 0]);
		const scan = { service: 'api' as const, imageRef, workspace };

		scanImage(scan, run);

		expect(calls).toEqual([
			['docker', ...scanArgs(scan)],
			['docker', ...sarifArgs(scan)],
			['docker', ...tableArgs(scan)],
		]);
	});
});
