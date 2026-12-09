import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { createGhWorkflowRunsReader } from './ci-develop-push-certification.ts';
import { execFileGh, ghText } from './ci-gh-api.ts';
import {
	MACHINERY_PATHS,
	buildQueueProof,
	certifyQueueFromEnvironment,
	verifyQueueSkip,
} from './ci-queue-certification.ts';
import type {
	QueueCertificationPorts,
	QueueProofSource,
	RevisionReader,
} from './ci-queue-certification.ts';
import { isDirectRun } from './is-direct-run.ts';
import { isRecord } from './json-value.ts';
import type { JsonObject, JsonValue } from './json-value.ts';

// #2710 step 3 adapters: `git` and `gh` behind the ports of
// ci-queue-certification.ts, plus the gate CLI that writes (pull_request) or
// verifies (merge_group) the proof.

/** The proof file a pull-request gate writes and uploads. */
export const QUEUE_PROOF_FILE = 'ci-queue-proof.json';

const git = (args: string[]): string =>
	execFileSync('git', args, {
		encoding: 'utf8',
		maxBuffer: 64 * 1024 * 1024,
	});

/** Adapter: `git` over the current checkout. */
export const gitRevisionReader: RevisionReader = {
	treeSha: (rev) => git(['rev-parse', `${rev}^{tree}`]).trim(),
	machineryEntries: (rev) =>
		git(['ls-tree', '-r', '-z', '--full-tree', rev, '--', ...MACHINERY_PATHS])
			.split('\0')
			.filter((record) => record !== '')
			.map((record) => {
				const tab = record.indexOf('\t');
				const [mode, type, object] = record.slice(0, tab).split(' ');
				if (tab < 0 || !mode || !type || !object) {
					throw new Error('git ls-tree returned a malformed record');
				}

				return { mode, type, object, path: record.slice(tab + 1) };
			}),
};

/** Adapter: `gh` over one repository. */
export const createGhQueueProofSource = (
	repository: string,
): QueueProofSource => ({
	pullRequestHeadSha: (pullNumber) =>
		ghText([
			`repos/${repository}/pulls/${pullNumber}`,
			'--jq',
			'.head.sha',
		]).trim(),
	pullRequestRuns: createGhWorkflowRunsReader(repository),
	hasProofArtifact: (runId, artifactName) =>
		ghText([
			`repos/${repository}/actions/runs/${runId}/artifacts?name=${artifactName}`,
			'--jq',
			'[.artifacts[] | select(.expired | not)] | length',
		]).trim() === '1',
	downloadProof: (runId, artifactName) => {
		const directory = mkdtempSync(path.join(tmpdir(), 'ci-queue-proof-'));
		const result = execFileGh([
			'run',
			'download',
			String(runId),
			'--repo',
			repository,
			'--name',
			artifactName,
			'--dir',
			directory,
		]);
		if (result.status !== 0) {
			throw new Error(`gh run download failed: ${result.stderr.trim()}`);
		}
		const parsed: JsonValue = JSON.parse(
			readFileSync(path.join(directory, QUEUE_PROOF_FILE), 'utf8'),
		);

		return parsed;
	},
});

export const DEFAULT_QUEUE_PORTS: QueueCertificationPorts = {
	source: createGhQueueProofSource,
	revisions: gitRevisionReader,
	now: () => new Date(),
};

const readOutputs = (raw: string): JsonObject => {
	const parsed: JsonValue = JSON.parse(raw);
	if (!isRecord(parsed)) {
		throw new Error('CI_CLASSIFIER_OUTPUTS is not a JSON object');
	}

	return parsed;
};

/** Pull-request side: writes the proof of the tree this gate just checked. */
const writeProof = (env: Record<string, string | undefined>): void => {
	const proof = buildQueueProof({
		machineryEntries: gitRevisionReader.machineryEntries('HEAD'),
		treeSha: gitRevisionReader.treeSha('HEAD'),
		classifierOutputs: readOutputs(env.CI_CLASSIFIER_OUTPUTS ?? '{}'),
		runId: Number(env.GITHUB_RUN_ID),
		runAttempt: Number(env.GITHUB_RUN_ATTEMPT),
		now: new Date(),
	});
	writeFileSync(QUEUE_PROOF_FILE, `${JSON.stringify(proof, null, 2)}\n`);
	console.log(
		`queue certification: wrote ${QUEUE_PROOF_FILE} proving ${proof.lanes.join(', ') || 'no lane'}`,
	);
};

/** Merge-queue side: re-derives the certification and proves the skips. */
const verifyQueue = (env: Record<string, string | undefined>): void => {
	const verdict = verifyQueueSkip({
		eventName: env.GITHUB_EVENT_NAME ?? '',
		classifierOutputs: readOutputs(env.CI_CLASSIFIER_OUTPUTS ?? '{}'),
		certification: certifyQueueFromEnvironment(env, DEFAULT_QUEUE_PORTS),
	});
	console.log(`queue certification: ${verdict.reason}`);
	if (!verdict.ok) {
		process.exit(1);
	}
};

if (isDirectRun(import.meta.url)) {
	if (process.argv[2] !== '--gate') {
		console.error(
			'Usage: node packages/scripts-ts/src/ci-queue-gate.ts --gate',
		);
		process.exit(1);
	}
	if (process.env.GITHUB_EVENT_NAME === 'pull_request') {
		writeProof(process.env);
	} else {
		verifyQueue(process.env);
	}
}
