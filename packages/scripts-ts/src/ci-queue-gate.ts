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
	QueueProof,
	QueueProofSource,
	RevisionReader,
} from './ci-queue-certification.ts';
import { isDirectRun } from './is-direct-run.ts';
import { isRecord } from './json-value.ts';
import type { JsonObject, JsonValue } from './json-value.ts';

// #2710 step 3 adapters: `git` and `gh` behind the ports of
// ci-queue-certification.ts, plus the gate CLI that writes (pull_request) or
// verifies (merge_group) the proof.

/** Tree of the proof written when the real one cannot be built; matches no commit. */
const NO_TREE = '0'.repeat(40);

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

/** One retry absorbs a transient GitHub API or download error. */
export const retryOnce = <Args extends unknown[], Result>(
	call: (...args: Args) => Result,
): ((...args: Args) => Result) => {
	return (...args) => {
		try {
			return call(...args);
		} catch {
			return call(...args);
		}
	};
};

const createRawGhQueueProofSource = (repository: string): QueueProofSource => ({
	pullRequestHeadSha: (pullNumber) =>
		ghText([
			`repos/${repository}/pulls/${pullNumber}`,
			'--jq',
			'.head.sha',
		]).trim(),
	pullRequestRuns: createGhWorkflowRunsReader(repository),
	runStartedAt: (runId) =>
		ghText([
			`repos/${repository}/actions/runs/${runId}`,
			'--jq',
			'.run_started_at',
		]).trim(),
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

/** Adapter: `gh` over one repository, each call retried once. */
export const createGhQueueProofSource = (
	repository: string,
): QueueProofSource => {
	const raw = createRawGhQueueProofSource(repository);

	return {
		pullRequestHeadSha: retryOnce(raw.pullRequestHeadSha),
		pullRequestRuns: retryOnce(raw.pullRequestRuns),
		runStartedAt: retryOnce(raw.runStartedAt),
		hasProofArtifact: retryOnce(raw.hasProofArtifact),
		downloadProof: retryOnce(raw.downloadProof),
	};
};

export const DEFAULT_QUEUE_PORTS: QueueCertificationPorts = {
	source: createGhQueueProofSource,
	revisions: gitRevisionReader,
};

const readOutputs = (raw: string): JsonObject => {
	const parsed: JsonValue = JSON.parse(raw);
	if (!isRecord(parsed)) {
		throw new Error('CI_CLASSIFIER_OUTPUTS is not a JSON object');
	}

	return parsed;
};

const writeProofFile = (proof: QueueProof): void => {
	writeFileSync(QUEUE_PROOF_FILE, `${JSON.stringify(proof, null, 2)}\n`);
};

/**
 * Pull-request side: writes the proof of the tree this gate just checked. The
 * proof only enables a later skip, so a failure here warns and writes a proof
 * of no lane (it matches no tree, so it certifies nothing) instead of failing
 * the pull-request gate; the merge queue then runs every lane.
 */
export const writeProof = (
	env: Record<string, string | undefined>,
	revisions: RevisionReader = gitRevisionReader,
	now: Date = new Date(),
): boolean => {
	const identity = {
		runId: Number(env.GITHUB_RUN_ID),
		runAttempt: Number(env.GITHUB_RUN_ATTEMPT),
		now,
	};
	try {
		const proof = buildQueueProof({
			...identity,
			machineryEntries: revisions.machineryEntries('HEAD'),
			treeSha: revisions.treeSha('HEAD'),
			classifierOutputs: readOutputs(env.CI_CLASSIFIER_OUTPUTS ?? '{}'),
		});
		writeProofFile(proof);
		console.log(
			`queue certification: wrote ${QUEUE_PROOF_FILE} proving ${proof.lanes.join(', ') || 'no lane'}`,
		);

		return true;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		console.log(
			`::warning title=Merge queue proof not written::${message}; the merge queue will run every lane for this pull request`,
		);
		writeProofFile(
			buildQueueProof({
				...identity,
				machineryEntries: [
					{ mode: '100644', type: 'blob', object: NO_TREE, path: 'justfile' },
				],
				treeSha: NO_TREE,
				classifierOutputs: {},
			}),
		);

		return false;
	}
};

/** Merge-queue side: re-derives the certification and proves the skips. */
export const verifyQueue = (
	env: Record<string, string | undefined>,
	ports: QueueCertificationPorts = DEFAULT_QUEUE_PORTS,
): boolean => {
	let verdict;
	try {
		verdict = verifyQueueSkip({
			eventName: env.GITHUB_EVENT_NAME ?? '',
			classifierOutputs: readOutputs(env.CI_CLASSIFIER_OUTPUTS ?? '{}'),
			certification: certifyQueueFromEnvironment(env, ports),
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		console.log(`queue certification: gate failed closed: ${message}`);

		return false;
	}
	console.log(`queue certification: ${verdict.reason}`);

	return verdict.ok;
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
	} else if (!verifyQueue(process.env)) {
		process.exit(1);
	}
}
