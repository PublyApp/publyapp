import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { test } from 'vitest';

import {
	CERTIFYING_WORKFLOW_PATH,
	DEVELOP_REF,
	certifyDevelopPush,
	certifyDevelopPushFromEnvironment,
	createGhWorkflowRunsReader,
	isDevelopPush,
	parseWorkflowRunsPage,
	verifyPushSkip,
} from './ci-develop-push-certification.ts';
import type {
	PushCertification,
	WorkflowRun,
	WorkflowRunReader,
} from './ci-develop-push-certification.ts';
import type { JsonObject, JsonValue } from './json-value.ts';
import { repoRoot } from './repo-root.ts';
import { fakeGhPrinting, withFakeGh } from './test-support/fake-gh.ts';

// #2604: the proof that a develop push skips its heavy lanes only when the
// merge queue already ran that exact commit green, and that every other case
// (including every unreadable one) runs everything.

const SHA = '18ddc2c2d4b134c8e1e60a1e296fc7580094f486';
const QUEUE_REF = `gh-readonly-queue/develop/pr-2594-c88c73a8fe0b61386e852988a9522ed7dc7e05fa`;

const run = (overrides: Partial<WorkflowRun> = {}): WorkflowRun => ({
	id: 47_520_575_217,
	head_sha: SHA,
	head_branch: QUEUE_REF,
	path: CERTIFYING_WORKFLOW_PATH,
	event: 'merge_group',
	conclusion: 'success',
	run_attempt: 1,
	pull_request_base_refs: [],
	...overrides,
});

const page = (runs: WorkflowRun[], totalCount = runs.length) => ({
	runs,
	totalCount,
});

test('a green merge_group run of this workflow on the exact commit certifies the push', () => {
	const certification = certifyDevelopPush({ sha: SHA, ...page([run()]) });

	assert.equal(certification.certified, true);
	assert.equal(certification.certified && certification.runId, 47_520_575_217);
	assert.match(
		certification.reason,
		/merge_group run 47520575217 .* succeeded on 18ddc2c2/,
	);
});

test('no run on the commit certifies nothing', () => {
	const certification = certifyDevelopPush({ sha: SHA, ...page([]) });

	assert.equal(certification.certified, false);
	assert.match(certification.reason, /no merge_group run/);
});

test('a merge_group run that did not succeed certifies nothing and names the conclusion', () => {
	const certification = certifyDevelopPush({
		sha: SHA,
		...page([run({ id: 1, conclusion: 'cancelled' })]),
	});

	assert.equal(certification.certified, false);
	assert.match(certification.reason, /cancelled/);
});

test('a run that is still unfinished certifies nothing', () => {
	const certification = certifyDevelopPush({
		sha: SHA,
		...page([run({ conclusion: null })]),
	});

	assert.equal(certification.certified, false);
	assert.match(certification.reason, /unfinished/);
});

test('the push run on the same commit cannot certify itself', () => {
	const certification = certifyDevelopPush({
		sha: SHA,
		...page([run({ event: 'push', head_branch: 'develop' })]),
	});

	assert.equal(certification.certified, false);
});

test('a green run of another workflow does not certify this one', () => {
	const certification = certifyDevelopPush({
		sha: SHA,
		...page([run({ path: '.github/workflows/deploy-images.yml' })]),
	});

	assert.equal(certification.certified, false);
});

test('a green run queued for another base branch does not certify develop', () => {
	const certification = certifyDevelopPush({
		sha: SHA,
		...page([run({ head_branch: `gh-readonly-queue/release/pr-2594-${SHA}` })]),
	});

	assert.equal(certification.certified, false);
});

test('a run whose head differs from the pushed commit does not certify it', () => {
	const certification = certifyDevelopPush({
		sha: SHA,
		...page([run({ head_sha: '0'.repeat(40) })]),
	});

	assert.equal(certification.certified, false);
});

test('an incomplete run page fails closed instead of certifying on a partial list', () => {
	const certification = certifyDevelopPush({
		sha: SHA,
		...page([run()], 2),
	});

	assert.equal(certification.certified, false);
	assert.match(certification.reason, /incomplete/);
});

test('the I/O parser rejects a malformed run entry instead of skipping over it', () => {
	assert.throws(
		() =>
			parseWorkflowRunsPage({
				total_count: 1,
				workflow_runs: [{ ...run(), id: '47520575217' }],
			}),
		/malformed/,
	);
});

test('the I/O parser rejects a non-object payload or missing run list', () => {
	const invalidPayloads: JsonValue[] = [
		null,
		'not a page',
		[],
		{},
		{ total_count: '1', workflow_runs: [] },
		{ total_count: 1, workflow_runs: 'not a list' },
	];
	for (const payload of invalidPayloads) {
		assert.throws(
			() => parseWorkflowRunsPage(payload),
			JSON.stringify(payload),
		);
	}
});

test('the I/O parser decodes a complete page into typed runs', () => {
	const decoded = parseWorkflowRunsPage({
		total_count: 1,
		workflow_runs: [{ ...run(), extra: 'ignored' }],
	});

	assert.deepEqual(decoded, { total_count: 1, runs: [run()] });
});

test('the gh reader queries the pushed commit and projects only the fields the decision reads', () => {
	const calls: string[][] = [];
	const reader = createGhWorkflowRunsReader('PublyApp/publyapp', (args) => {
		calls.push([...args]);
		return {
			status: 0,
			stdout: JSON.stringify({ total_count: 1, workflow_runs: [run()] }),
			stderr: '',
		};
	});

	const decoded = reader(SHA);

	assert.equal(calls.length, 1, 'one request for one commit');
	assert.deepEqual(calls[0], [
		`repos/PublyApp/publyapp/actions/runs?head_sha=${SHA}&per_page=100`,
		'--jq',
		'{total_count, workflow_runs: [.workflow_runs[] | {id, head_sha, head_branch, path, event, conclusion, run_attempt, pull_request_base_refs: [.pull_requests[]?.base.ref]}]}',
	]);
	assert.deepEqual(decoded, { total_count: 1, runs: [run()] });
});

test('the gh reader rejects a payload that is missing the run list', () => {
	const reader = createGhWorkflowRunsReader('PublyApp/publyapp', () => ({
		status: 0,
		stdout: '{"total_count":1}',
		stderr: '',
	}));

	assert.throws(() => reader(SHA), /without total_count\/workflow_runs/);
});

test('the gh reader turns a nonzero gh exit into a failure, never an empty page', () => {
	const reader = createGhWorkflowRunsReader('PublyApp/publyapp', () => ({
		status: 3,
		stdout: '',
		stderr: 'gh: HTTP 403',
	}));

	assert.throws(() => reader(SHA), /status 3.*HTTP 403/);
});

test('a value that is not a full commit SHA cannot be certified', () => {
	for (const sha of ['', '18ddc2c2', 'HEAD', SHA.toUpperCase()]) {
		const certification = certifyDevelopPush({ sha, ...page([run()]) });

		assert.equal(certification.certified, false, sha);
		assert.match(certification.reason, /full commit SHA/, sha);
	}
});

test('only a push whose ref is develop may be certified', () => {
	assert.equal(isDevelopPush('push', DEVELOP_REF), true);
	assert.equal(isDevelopPush('pull_request', DEVELOP_REF), false);
	assert.equal(isDevelopPush('merge_group', DEVELOP_REF), false);
	assert.equal(isDevelopPush('push', 'refs/heads/release'), false);
	assert.equal(isDevelopPush('push', ''), false);
});

test('the environment resolver does not query anything outside a develop push', () => {
	const reader = () => {
		throw new Error('the run list must not be read outside a develop push');
	};
	const certification = certifyDevelopPushFromEnvironment(
		{
			GITHUB_EVENT_NAME: 'pull_request',
			GITHUB_REF: 'refs/pull/2604/merge',
			GH_REPO: 'PublyApp/publyapp',
			GITHUB_SHA: SHA,
		},
		reader,
	);

	assert.equal(certification.certified, false);
	assert.match(certification.reason, /not a develop push/);
});

test('the environment resolver fails closed when the run list cannot be read', () => {
	const certification = certifyDevelopPushFromEnvironment(
		{
			GITHUB_EVENT_NAME: 'push',
			GITHUB_REF: DEVELOP_REF,
			GH_REPO: 'PublyApp/publyapp',
			GITHUB_SHA: SHA,
		},
		() => {
			throw new Error('gh api is unavailable');
		},
	);

	assert.equal(certification.certified, false);
	assert.match(certification.reason, /gh api is unavailable/);
});

test('the environment resolver reads the repository run list for the pushed commit', () => {
	let requestedSha = '';
	const readRuns = (repository: string): WorkflowRunReader => {
		assert.equal(repository, 'PublyApp/publyapp');
		return (sha) => {
			requestedSha = sha;
			return { runs: [run()], total_count: 1 };
		};
	};
	const certification = certifyDevelopPushFromEnvironment(
		{
			GITHUB_EVENT_NAME: 'push',
			GITHUB_REF: DEVELOP_REF,
			GH_REPO: 'PublyApp/publyapp',
			GITHUB_SHA: SHA,
		},
		readRuns,
	);

	assert.equal(certification.certified, true);
	assert.equal(requestedSha, SHA);
});

const certified: PushCertification = {
	certified: true,
	runId: 47_520_575_217,
	reason: 'merge_group run 47520575217 succeeded',
};

test('the gate accepts a push that ran every lane', () => {
	const verdict = verifyPushSkip({
		eventName: 'push',
		ref: DEVELOP_REF,
		classifierOutputs: {
			quality: 'true',
			front: 'true',
			api: 'true',
			e2e: 'true',
			docs: 'true',
			react: 'true',
		},
	});

	assert.equal(verdict.ok, true);
	assert.match(verdict.reason, /every lane ran/);
});

test('the gate accepts a fully skipped push only with a certification', () => {
	const outputs = {
		quality: 'false',
		front: 'false',
		api: 'false',
		e2e: 'false',
		docs: 'false',
		react: 'false',
	};
	const skipped = verifyPushSkip({
		eventName: 'push',
		ref: DEVELOP_REF,
		classifierOutputs: outputs,
		certification: certified,
	});

	assert.equal(skipped.ok, true);
	assert.match(skipped.reason, /every lane was skipped/);
	assert.match(skipped.reason, /merge_group run 47520575217/);
});

test('the gate refuses a fully skipped push with no certification, naming why', () => {
	const verdict = verifyPushSkip({
		eventName: 'push',
		ref: DEVELOP_REF,
		classifierOutputs: {
			quality: 'false',
			front: 'false',
			api: 'false',
			e2e: 'false',
			docs: 'false',
			react: 'false',
		},
		certification: {
			certified: false,
			reason: 'no merge_group run of .github/workflows/ci.yml at this commit',
		},
	});

	assert.equal(verdict.ok, false);
	assert.match(verdict.reason, /no merge_group run/);
});

test('the gate refuses a partial lane set on a push', () => {
	const verdict = verifyPushSkip({
		eventName: 'push',
		ref: DEVELOP_REF,
		classifierOutputs: {
			quality: 'true',
			front: 'false',
			api: 'false',
			e2e: 'false',
			docs: 'false',
			react: 'false',
		},
	});

	assert.equal(verdict.ok, false);
	assert.match(verdict.reason, /partial set/);
});

test('the gate refuses a skipped lane set on a non-develop push', () => {
	const verdict = verifyPushSkip({
		eventName: 'push',
		ref: 'refs/heads/release',
		classifierOutputs: {
			quality: 'false',
			front: 'false',
			api: 'false',
			e2e: 'false',
			docs: 'false',
			react: 'false',
		},
		certification: certified,
	});

	assert.equal(verdict.ok, false);
	assert.match(verdict.reason, /only a develop push/);
});

test('the gate refuses a lane subset even when it is certified', () => {
	const subsets: JsonObject[] = [{ quality: 'false' }, { quality: 'true' }, {}];
	for (const classifierOutputs of subsets) {
		const verdict = verifyPushSkip({
			eventName: 'push',
			ref: DEVELOP_REF,
			classifierOutputs,
			certification: certified,
		});

		assert.equal(verdict.ok, false, JSON.stringify(classifierOutputs));
		assert.match(verdict.reason, /exactly the six lanes/);
	}
});

test('the gate refuses an extra lane key even when every real lane ran', () => {
	const verdict = verifyPushSkip({
		eventName: 'push',
		ref: DEVELOP_REF,
		classifierOutputs: {
			quality: 'true',
			front: 'true',
			api: 'true',
			e2e: 'true',
			docs: 'true',
			react: 'true',
			unknown: 'true',
		},
	});

	assert.equal(verdict.ok, false);
	assert.match(verdict.reason, /exactly the six lanes/);
});

test('the gate refuses missing or non-literal classifier outputs', () => {
	const malformed: JsonObject[] = [
		{},
		{ quality: '', front: 'false', api: 'false', e2e: 'false' },
		{
			quality: null,
			front: 'false',
			api: 'false',
			e2e: 'false',
			docs: 'false',
			react: 'false',
		},
	];
	for (const classifierOutputs of malformed) {
		const verdict = verifyPushSkip({
			eventName: 'push',
			ref: DEVELOP_REF,
			classifierOutputs,
		});

		assert.equal(verdict.ok, false);
		assert.match(verdict.reason, /failing closed/);
	}
});

test('the gate leaves pull_request and merge_group runs alone', () => {
	for (const eventName of ['pull_request', 'merge_group']) {
		const verdict = verifyPushSkip({
			eventName,
			ref: 'refs/pull/2604/merge',
			classifierOutputs: { quality: 'false' },
		});

		assert.equal(verdict.ok, true, eventName);
		assert.match(verdict.reason, /not a push/);
	}
});

const skippedOutputs: JsonObject = {
	quality: 'false',
	front: 'false',
	api: 'false',
	e2e: 'false',
	docs: 'false',
	react: 'false',
};

test('the gate fails closed on a missing or unknown event that skipped lanes', () => {
	for (const eventName of ['', 'workflow_dispatch', 'schedule']) {
		const verdict = verifyPushSkip({
			eventName,
			ref: DEVELOP_REF,
			classifierOutputs: skippedOutputs,
		});

		assert.equal(verdict.ok, false, eventName || '(missing)');
		assert.match(verdict.reason, /event/);
	}
});

test('the gate accepts a missing or unknown event when every lane ran', () => {
	for (const eventName of ['', 'workflow_dispatch']) {
		const verdict = verifyPushSkip({
			eventName,
			ref: DEVELOP_REF,
			classifierOutputs: {
				quality: 'true',
				front: 'true',
				api: 'true',
				e2e: 'true',
				docs: 'true',
				react: 'true',
			},
		});

		assert.equal(verdict.ok, true, eventName || '(missing)');
		assert.match(verdict.reason, /every lane ran/);
	}
});

const certificationScript = path.join(
	repoRoot(),
	'packages/scripts-ts/src/ci-develop-push-certification.ts',
);

const spawnVerification = (env: Record<string, string>, args = ['--verify']) =>
	spawnSync(process.execPath, [certificationScript, ...args], {
		encoding: 'utf8',
		env: { ...process.env, ...env },
	});

const certifiedPushPage = JSON.stringify({
	total_count: 1,
	workflow_runs: [run()],
});

test('the gate CLI refuses to run without --verify', () => {
	const result = spawnVerification({}, []);

	assert.equal(result.status, 1);
	assert.match(result.stderr, /Usage:/);
});

test('the gate CLI exits clean when every lane ran on a push', () => {
	const result = spawnVerification({
		GITHUB_EVENT_NAME: 'push',
		GITHUB_REF: DEVELOP_REF,
		GITHUB_SHA: SHA,
		CI_CLASSIFIER_OUTPUTS: JSON.stringify({
			quality: 'true',
			front: 'true',
			api: 'true',
			e2e: 'true',
			docs: 'true',
			react: 'true',
		}),
	});

	assert.equal(result.status, 0, result.stderr);
	assert.match(result.stdout, /every lane ran/);
});

test('the gate CLI refuses a skipped push it cannot certify', () => {
	const result = spawnVerification({
		GITHUB_EVENT_NAME: 'push',
		GITHUB_REF: DEVELOP_REF,
		GITHUB_SHA: SHA,
		GH_REPO: '',
		CI_CLASSIFIER_OUTPUTS: JSON.stringify({
			quality: 'false',
			front: 'false',
			api: 'false',
			e2e: 'false',
			docs: 'false',
			react: 'false',
		}),
	});

	assert.equal(result.status, 1);
	assert.match(result.stderr, /GH_REPO is not set/);
});

test('the gate CLI accepts a fully skipped push the merge queue certified', () => {
	withFakeGh(fakeGhPrinting(certifiedPushPage), (dir) => {
		const result = spawnVerification({
			GITHUB_EVENT_NAME: 'push',
			GITHUB_REF: DEVELOP_REF,
			GITHUB_SHA: SHA,
			GH_REPO: 'PublyApp/publyapp',
			PATH: `${dir}:${process.env.PATH ?? ''}`,
			CI_CLASSIFIER_OUTPUTS: JSON.stringify({
				quality: 'false',
				front: 'false',
				api: 'false',
				e2e: 'false',
				docs: 'false',
				react: 'false',
			}),
		});

		assert.equal(result.status, 0, result.stderr);
		assert.match(result.stdout, /every lane was skipped/);
		assert.match(result.stdout, /merge_group run 47520575217/);
	});
});

test('the gate CLI fails closed on unreadable classifier outputs', () => {
	const result = spawnVerification({
		GITHUB_EVENT_NAME: 'push',
		GITHUB_REF: DEVELOP_REF,
		CI_CLASSIFIER_OUTPUTS: 'not json',
	});

	assert.equal(result.status, 1);
	assert.match(result.stderr, /cannot read CI_CLASSIFIER_OUTPUTS/);
});

test('the gate CLI fails closed when the event name is missing and lanes were skipped', () => {
	const result = spawnVerification({
		GITHUB_EVENT_NAME: '',
		GITHUB_REF: DEVELOP_REF,
		CI_CLASSIFIER_OUTPUTS: JSON.stringify(skippedOutputs),
	});

	assert.equal(result.status, 1);
	assert.match(result.stderr, /missing/);
});
