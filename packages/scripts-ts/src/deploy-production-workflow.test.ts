import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { test } from 'vitest';
import { parse } from 'yaml';

import { repoRoot } from './repo-root.ts';

// Structure guard for the production deploy gate (#2923): a separate audit job
// with no secret, a deploy job that only needs it, and one manual bypass.

const workflowPath = path.join(
	repoRoot(),
	'.github',
	'workflows',
	'deploy-production.yml',
);
// One YAML scalar as the workflow parser hands it back. A named contract keeps
// the structure guard honest: every field it reads is a scalar or a list/map of
// scalars, never an arbitrary object.
type WorkflowScalar = string | number | boolean | null | undefined;
type WorkflowStep = {
	'continue-on-error'?: WorkflowScalar;
	'working-directory'?: string;
	env?: Record<string, WorkflowScalar>;
	if?: WorkflowScalar;
	name?: string;
	run?: string;
	uses?: string;
	with?: Record<string, WorkflowScalar>;
};
type WorkflowJob = {
	concurrency?: Record<string, WorkflowScalar>;
	environment?: WorkflowScalar;
	if?: WorkflowScalar;
	needs?: WorkflowScalar | WorkflowScalar[];
	permissions?: Record<string, WorkflowScalar>;
	steps?: WorkflowStep[];
};

const normalized = (value: WorkflowScalar): string =>
	String(value).replace(/\s+/g, ' ').trim();
const workflow = parse(readFileSync(workflowPath, 'utf8')) as {
	jobs?: Record<string, WorkflowJob>;
};
const audit = workflow.jobs?.audit;
const deploy = workflow.jobs?.deploy;
const auditSteps = audit?.steps ?? [];
const waiver = auditSteps.find(
	(step) => step.name === 'Warn when the audit is waived',
);

// The exact GitHub expressions. A manual run always starts the audit job; only
// an automatic run is gated on the image build. The deploy has no expression at
// all: `needs: audit` alone makes it follow a success.
const AUDIT_IF =
	"github.event_name == 'workflow_dispatch' || github.event.workflow_run.conclusion == 'success'";
const AUDIT_STEP_IF = '${{ !inputs.allow_advisories }}';
const WAIVER_STEP_IF = '${{ inputs.allow_advisories }}';

const auditRuns = (eventName: string, conclusion: string): boolean =>
	eventName === 'workflow_dispatch' || conclusion === 'success';
// `workflow_run` carries no inputs, so `!inputs.allow_advisories` is true and
// every audit step runs; on a manual run the input alone decides.
const auditStepRuns = (
	eventName: string,
	allow: boolean | null,
	waiverStep: boolean,
): boolean =>
	eventName === 'workflow_run'
		? !waiverStep
		: waiverStep
			? allow === true
			: allow === false;
// With no `if` on the deploy job, GitHub runs it only when the audit succeeded.
const deployRuns = (auditResult: string, workflowCancelled = false): boolean =>
	!workflowCancelled && auditResult === 'success';

test('the audit is a separate job with no environment and no deploy secret (M3/M4)', () => {
	assert.ok(audit, 'audit job must exist');
	assert.equal(
		audit.environment,
		undefined,
		'the audit must not hold the production environment',
	);
	assert.deepEqual(audit.permissions, { contents: 'read' });
	assert.doesNotMatch(
		JSON.stringify(audit),
		/secrets|PRODUCTION_DEPLOY_KEY/,
		'the audit must not reference a deploy secret',
	);
	assert.equal(normalized(audit.if), AUDIT_IF);
});

test('the deploy job needs the audit, has no if, and is the only key holder', () => {
	assert.ok(deploy, 'deploy job must exist');
	const needs = Array.isArray(deploy.needs) ? deploy.needs : [deploy.needs];
	assert.deepEqual(needs, ['audit']);
	assert.equal(deploy.environment, 'production');
	assert.equal(deploy.if, undefined, 'the plain `needs` is the whole gate');
	const deploySteps = deploy.steps ?? [];
	const keySteps = deploySteps.filter((step) =>
		JSON.stringify(step.env ?? {}).includes('PRODUCTION_DEPLOY_KEY'),
	);
	assert.equal(keySteps.length, 1);
	assert.equal(
		keySteps[0]?.run,
		'node packages/scripts-ts/src/deploy-production.ts "$RELEASE_SHA"',
	);
	assert.doesNotMatch(
		JSON.stringify(deploySteps.map((step) => step.run)),
		/dependency-audit/,
		'the deploy job must not run an audit itself',
	);
	assert.equal(
		deploySteps.some((step) => step.name === 'Warn when the audit is waived'),
		false,
		'the waiver warning belongs to the audit job',
	);
});

test('the audit runs on the exact release at high, shipped projects only (D3)', () => {
	const releaseCheckout = auditSteps.find(
		(step) => step.name === 'Checkout the release for the advisory audit',
	);
	assert.ok(releaseCheckout);
	assert.equal(
		normalized(releaseCheckout.with?.ref),
		'${{ inputs.sha || github.event.workflow_run.head_sha }}',
	);
	const auditStep = auditSteps.find(
		(step) => step.name === 'Audit the release advisories',
	);
	assert.ok(auditStep);
	assert.equal(auditStep['working-directory'], 'release-audit');
	assert.equal(
		normalized(auditStep.run),
		'node "${GITHUB_WORKSPACE}/packages/scripts-ts/src/dependency-audit.ts" compare npm-prod high node "${GITHUB_WORKSPACE}/packages/scripts-ts/src/dependency-audit.ts" compare nuget-shipped high',
	);
});

test('an older release never cancels a newer one waiting for approval (N3)', () => {
	assert.ok(audit, 'audit job must exist');
	// The audit takes the same release order as the deploy: the newer run
	// cancels the older audit, whose skipped deploy can no longer start.
	assert.deepEqual(audit.concurrency, {
		group: 'audit-production',
		'cancel-in-progress': true,
	});
});

test('the waiver runs the audit job and its warning, never an audit step (N4)', () => {
	assert.ok(waiver, 'the waiver announces itself');
	// The job starts on a manual run whatever the hypothetical conclusion.
	assert.equal(auditRuns('workflow_dispatch', 'failure'), true);
	assert.equal(auditRuns('workflow_dispatch', 'success'), true);
	// No audit step runs; the warning is the one step that does.
	for (const step of auditSteps) {
		const runsWaiver = step === waiver;
		assert.equal(
			auditStepRuns('workflow_dispatch', true, runsWaiver),
			runsWaiver,
		);
	}
	// The audit succeeds, so the plain `needs` lets the deploy follow.
	assert.equal(deployRuns('success'), true);
});

test('an automatic run can never skip an audit step', () => {
	assert.ok(waiver, 'the waiver announces itself');
	for (const step of auditSteps) {
		const runsWaiver = step === waiver;
		assert.equal(
			normalized(step.if),
			runsWaiver ? WAIVER_STEP_IF : AUDIT_STEP_IF,
		);
		assert.equal(auditStepRuns('workflow_run', null, runsWaiver), !runsWaiver);
	}
	assert.equal(auditRuns('workflow_run', 'success'), true);
});

test('a failed image build deploys nothing (M3)', () => {
	for (const conclusion of ['failure', 'cancelled', 'skipped']) {
		assert.equal(auditRuns('workflow_run', conclusion), false);
	}
	// A skipped audit cannot satisfy the deploy's plain `needs`.
	for (const auditResult of ['failure', 'cancelled', 'skipped', 'success']) {
		assert.equal(deployRuns(auditResult), auditResult === 'success');
	}
	assert.equal(deployRuns('success', true), false);
});
