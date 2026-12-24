import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { test } from 'vitest';
import { parse } from 'yaml';

import { repoRoot } from './repo-root.ts';

// Structure guard for the production deploy gate (M3/M4, #2923). The deploy
// job used to audit the release itself, on the same runner and workspace that
// later received the production deploy key. The audit is now a separate job
// with no environment and no secret, and the deploy `needs` it. These tests
// pin that split and the one approved bypass.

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

// The exact GitHub expressions both jobs must carry. A manual waiver skips
// the audit and opens the deploy; the automatic path needs a successful audit.
const AUDIT_IF =
	"(github.event_name == 'workflow_dispatch' && inputs.allow_advisories == false) || (github.event_name == 'workflow_run' && github.event.workflow_run.conclusion == 'success')";
const DEPLOY_IF =
	"!cancelled() && (inputs.allow_advisories == true || needs.audit.result == 'success')";

const auditRuns = (
	eventName: string,
	allow: boolean,
	conclusion: string,
): boolean =>
	(eventName === 'workflow_dispatch' && allow === false) ||
	(eventName === 'workflow_run' && conclusion === 'success');
const deployRuns = (
	eventName: string,
	allow: boolean,
	auditResult: string,
	workflowCancelled = false,
): boolean =>
	// `workflow_run` carries no inputs, so the automatic deploy can only take
	// the `needs.audit.result == 'success'` branch.
	!workflowCancelled &&
	((eventName === 'workflow_dispatch' && allow === true) ||
		auditResult === 'success');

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

test('the deploy job needs the audit and is the only key holder', () => {
	assert.ok(deploy, 'deploy job must exist');
	const needs = Array.isArray(deploy.needs) ? deploy.needs : [deploy.needs];
	assert.deepEqual(needs, ['audit']);
	assert.equal(deploy.environment, 'production');
	assert.equal(normalized(deploy.if), DEPLOY_IF);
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
	const waiverWarning = deploySteps.find(
		(step) => step.name === 'Warn when the audit is waived',
	);
	assert.ok(waiverWarning, 'the waived deploy announces itself');
	assert.equal(
		normalized(waiverWarning.if),
		"github.event_name == 'workflow_dispatch' && inputs.allow_advisories == true",
	);
});

test('the audit runs on the exact release at high, shipped projects only (D3)', () => {
	assert.ok(audit);
	const auditSteps = audit.steps ?? [];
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
	// cancels the older audit, whose cancelled `needs` can no longer start a
	// deploy that would cancel the newer one still waiting for its approval.
	assert.deepEqual(audit.concurrency, {
		group: 'audit-production',
		'cancel-in-progress': true,
	});
});

test('a skipped, failed or cancelled audit never opens the automatic deploy (M3)', () => {
	// The automatic path (workflow_run, no inputs) must require `success`.
	for (const auditResult of ['success', 'skipped', 'failure', 'cancelled']) {
		assert.equal(
			deployRuns('workflow_run', false, auditResult),
			auditResult === 'success',
			`automatic deploy with audit ${auditResult}`,
		);
	}
	// A cancelled audit is also a cancelled workflow: the status function
	// removes the automatic path even before the result is read.
	assert.equal(deployRuns('workflow_run', false, 'cancelled', true), false);
	// A manual waiver is the one approved bypass; a manual run that was not
	// waived still needs a successful audit.
	assert.equal(deployRuns('workflow_dispatch', true, 'skipped'), true);
	assert.equal(deployRuns('workflow_dispatch', true, 'failure'), true);
	assert.equal(deployRuns('workflow_dispatch', false, 'failure'), false);
	assert.equal(deployRuns('workflow_dispatch', false, 'skipped'), false);
	assert.equal(deployRuns('workflow_dispatch', false, 'success'), true);
	// A cancelled workflow never deploys, not even with the waiver.
	assert.equal(deployRuns('workflow_dispatch', true, 'skipped', true), false);
});

test('the audit job skips only a manual waiver, never an automatic run (M3)', () => {
	assert.equal(auditRuns('workflow_dispatch', true, 'success'), false);
	assert.equal(auditRuns('workflow_dispatch', false, 'success'), true);
	assert.equal(auditRuns('workflow_run', false, 'success'), true);
	assert.equal(auditRuns('workflow_run', false, 'failure'), false);
	assert.equal(auditRuns('workflow_run', false, 'cancelled'), false);
});
