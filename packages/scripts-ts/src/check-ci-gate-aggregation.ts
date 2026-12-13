import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { CI_JOB_FOLDS, hostJobIdOf, hostJobIdsOf } from './ci-job-folds.ts';
import type { CiJobFolds } from './ci-job-folds.ts';
import { LANE_OUTPUTS } from './ci-lane-outputs.ts';
import {
	hasE2eTransportContract,
	isE2eTransportStep,
	isValidE2eTransportProfile,
} from './ci-lane-result.ts';
import type { LaneResultMode } from './ci-lane-result.ts';
import { NON_VITEST_COMMANDS } from './ci-non-vitest-manifest.ts';
import { isDirectRun } from './is-direct-run.ts';
import { isRecord, jsonText } from './json-value.ts';
import type { JsonObject, JsonValue } from './json-value.ts';

/** The classifier's lane set; aliased to the one lane source, never re-listed. */
export const CLASSIFIER_LANES = LANE_OUTPUTS;

export type ClassifierLane = (typeof CLASSIFIER_LANES)[number];

/**
 * The complete set of events the central workflow may subscribe to: the two
 * required-check events and the optional post-merge `push`. This is the single
 * source of truth for the gate's known-event set, the structure guard's
 * trigger allow-list, and the exact `on:` check, so adding or renaming a
 * trigger cannot update one of them and leave another stale.
 */
export const CENTRAL_CI_EVENTS = [
	'pull_request',
	'merge_group',
	'push',
] as const;

export type CentralCiEvent = (typeof CENTRAL_CI_EVENTS)[number];

/**
 * The parallel jobs that replace the retired serial `verification` job
 * (#ci-slim). Every entry is a real workflow job that owns its own
 * `ci-lane-result` artifact, its own lane contracts below, and its own parent
 * result in the gate. The list is the single source of truth for the artifact
 * key set, so a job added or dropped here cannot silently leave the aggregate
 * gate blind to it.
 */
export const EXPECTED_VERIFICATION_JOB_KEYS = [
	'quality-js',
	'quality-dotnet',
	'guards',
	'docs-react',
	'front-build',
	'front-guards',
	'front-quality',
] as const;

/**
 * The one job allowed to carry the nested front non-Vitest report. It is the
 * only job that runs `run-non-vitest-report-all.ts`, and the aggregate gate
 * requires the report on exactly this job's `front` lane.
 */
export const FRONT_REPORT_JOB_ID = 'front-guards';

export const EXPECTED_UPSTREAM_JOB_KEYS = [
	'classify',
	...EXPECTED_VERIFICATION_JOB_KEYS,
	'audit-development',
	'audit-production',
	'api/1',
	'api/2',
	'api/3',
	'api/4',
	'api/5',
	'api/6',
	'api/7',
	'api/8',
	'api-build',
	'api-contract',
	'front-vitest/1',
	'front-vitest/2',
	'front-vitest/3',
	'front-vitest/4',
	'e2e-build',
	'e2e-smoke',
	'e2e-test/1',
	'e2e-test/2',
	'e2e-test/3',
	'e2e-test/4',
	'e2e-test/5',
	'e2e-test/6',
	'e2e-cleanup',
] as const;

export type UpstreamJobKey = (typeof EXPECTED_UPSTREAM_JOB_KEYS)[number];

export type StepEvidence = {
	id: string;
	execution: 'executed' | 'skipped';
	outcome: 'success' | 'failure' | 'cancelled' | 'skipped';
	exit_code?: number;
	signal?: string | null;
};

export type LaneEvidence = {
	mode: 'relevant' | 'not_applicable';
	expected_steps: string[];
	steps: StepEvidence[];
};

export type CiLaneResult = {
	schema_version: 1;
	run_id: number;
	run_attempt: number;
	event_sha: string;
	workflow_path: string;
	workflow_ref: string;
	workflow_event: string;
	artifact_name: string;
	artifact_filename: string;
	job: {
		key: string;
		id: string;
		matrix?: { shard: number };
		lanes: Record<string, LaneEvidence>;
		conclusion?: string;
	};
};

export type AggregateInput = {
	run_id: number;
	run_attempt: number;
	event_sha?: string;
	event_name?: string;
	workflow_path?: string;
	workflow_ref?: string;
	classifier: {
		result: string;
		outputs: Record<string, unknown>;
	};
	records: JsonValue[];
	central_results?: Record<string, string>;
	artifact_filenames?: string[];
	observed_artifacts?: ObservedArtifact[];
};

export type ObservedArtifact = {
	container: string;
	filename: string;
	file_path: string;
	record: JsonValue;
};

export type CiLaneResultContext = {
	runId: number;
	runAttempt: number;
	eventSha: string;
	eventName: string;
	workflowPath: string;
	workflowRef: string;
};

const CENTRAL_PARENT_LANE_KEYS = [
	...EXPECTED_VERIFICATION_JOB_KEYS,
	'audit-development',
	'audit-production',
	'api',
	'api-build',
	'api-contract',
	'front-vitest',
	'e2e-build',
	'e2e-smoke',
	'e2e-test',
	'e2e-cleanup',
] as const;

/**
 * The workflow jobs whose `needs.<job>.result` the gate reads: one per lane key,
 * except that lanes folded into one job (ci-job-folds.ts) share their host.
 */
export const centralParentKeys = (folds: CiJobFolds = CI_JOB_FOLDS): string[] =>
	hostJobIdsOf(CENTRAL_PARENT_LANE_KEYS, folds);

export const CENTRAL_PARENT_KEYS = centralParentKeys();

/**
 * A parent job owns its own key, any `<parent>/<shard>` key, or any lane key
 * folded into it, so a sharded or folded lane makes its parent expected.
 */
export const parentIsExpected = (
	parent: string,
	expectedKeys: readonly string[],
	folds: CiJobFolds = CI_JOB_FOLDS,
): boolean =>
	expectedKeys.some((key) => hostJobIdOf(key.split('/')[0], folds) === parent);

export type AggregateResult = {
	ok: boolean;
	expected_keys: string[];
	observed_keys: string[];
	failures: string[];
};

export type ClassifierEvent = Exclude<CentralCiEvent, 'push'>;

/**
 * The two e2e lanes are event-scoped (#2260): the twelve-spec smoke lane runs
 * on every pull request, the full suite runs in the merge queue. This table is
 * the single source of truth for both the workflow's step/job conditions and
 * the gate's expected-key set — `classifierCondition` below renders the
 * positive predicate, the structure guard renders the negative one for the
 * `not_applicable` sentinel.
 */
export const CENTRAL_EVENT_SCOPED_LANES = {
	'e2e-smoke': {
		event: 'pull_request',
		positive: "github.event_name == 'pull_request'",
		negative: "github.event_name != 'pull_request'",
	},
	'e2e-test': {
		event: 'merge_group',
		positive: "github.event_name == 'merge_group'",
		negative: "github.event_name != 'merge_group'",
	},
} as const satisfies Record<
	string,
	{ event: ClassifierEvent; positive: string; negative: string }
>;

export type JobContract = {
	id: string;
	lane: string;
	classifierLane?: ClassifierLane;
	/**
	 * The one event that owns this lane (#2267), derived from
	 * `CENTRAL_EVENT_SCOPED_LANES`. On any other event the classifier boolean
	 * cannot make the lane relevant, so the workflow scopes it away and the only
	 * valid mode is `not_applicable`.
	 */
	classifierEvent?: ClassifierEvent;
	/**
	 * A support lane (`setup`) carries only the job's prerequisite steps: it
	 * always executes when its job executes and never decides whether the job
	 * starts. Every other lane without a `classifierLane` is always applicable,
	 * so its job may never be skipped.
	 */
	support?: boolean;
	expectedSteps: string[];
	sentinel: string;
};

type JobLaneContracts = Record<string, JobContract[]>;

const contract = (
	id: string,
	lane: string,
	expectedSteps: string[],
	classifierLane?: ClassifierLane,
): JobContract => {
	const sentinel =
		expectedSteps.find((step) => step.endsWith('.not-applicable')) ??
		`${id}.not-applicable`;
	return {
		id,
		lane,
		classifierLane,
		classifierEvent:
			CENTRAL_EVENT_SCOPED_LANES[id as keyof typeof CENTRAL_EVENT_SCOPED_LANES]
				?.event,
		expectedSteps,
		sentinel,
	};
};

const supportContract = (id: string, expectedSteps: string[]): JobContract => ({
	...contract(id, 'setup', expectedSteps),
	support: true,
});

const baseJobLaneContracts = {
	classify: [
		contract('classify', 'classifier', [
			'classify.checkout',
			'classify.base_checkout',
			'classify.setup_node',
			'classify.run',
		]),
	],
	'quality-js': [
		supportContract('quality-js', [
			'quality-js.checkout',
			'quality-js.install_pnpm',
			'quality-js.setup_node',
			'quality-js.setup_just',
			'quality-js.install_workspace',
			'quality-js.trusted_postinstall',
			'quality-js.prepare_hooks',
			'quality-js.materialize_env',
		]),
		contract(
			'quality-js',
			'quality',
			[
				'quality-js.assert_pins',
				'quality-js.format',
				'quality-js.lint',
				'quality-js.complexity',
				'quality-js.lint_ts_test',
				'quality-js.lint_ts_typecheck',
				'quality-js.client_typecheck',
				'quality-js.knip',
				'quality-js.shared_typecheck',
				'quality-js.shared_test',
			],
			'quality',
		),
	],
	'quality-dotnet': [
		supportContract('quality-dotnet', [
			'quality-dotnet.checkout',
			'quality-dotnet.install_pnpm',
			'quality-dotnet.setup_node',
			'quality-dotnet.setup_dotnet',
			'quality-dotnet.setup_just',
			'quality-dotnet.install_workspace',
			'quality-dotnet.trusted_postinstall',
			'quality-dotnet.prepare_hooks',
		]),
		contract(
			'quality-dotnet',
			'quality',
			[
				'quality-dotnet.dotnet_restore',
				'quality-dotnet.dotnet_build',
				'quality-dotnet.nuget_audit',
				'quality-dotnet.nuget_fixtures',
				'quality-dotnet.analyzers',
			],
			'quality',
		),
	],
	guards: [
		supportContract('guards', [
			'guards.checkout',
			'guards.install_pnpm',
			'guards.setup_node',
			'guards.setup_just',
			'guards.install_workspace',
			'guards.trusted_postinstall',
			'guards.prepare_hooks',
			'guards.materialize_env',
		]),
		contract(
			'guards',
			'quality',
			[
				'guards.ci_guard_suite',
				'guards.ci_guard_spawners',
				'guards.ci_drift_tests',
				'guards.npm_audit_runner',
				'guards.production_audit_test',
				'guards.formatter_scope',
				'guards.front_lint_test',
				'guards.ci_contract_tests',
				'guards.ci_drift',
				'guards.action_versions',
				'guards.project_closure',
				'guards.quality.not-applicable',
			],
			'quality',
		),
		contract('guards', 'tracked-guards', [
			'guards.no_ignored_tracked',
			'guards.no_dockerignore_shadow',
		]),
		contract('guards', 'api-paths', [
			'guards.api-paths-tests',
			'guards.api-paths',
		]),
		contract('guards', 'quality-gates', [
			'guards.quality_ratchet',
			'guards.catalog',
		]),
	],
	'docs-react': [
		supportContract('docs-react', [
			'docs-react.checkout',
			'docs-react.install_pnpm',
			'docs-react.setup_node',
			'docs-react.setup_just',
			'docs-react.install_workspace',
			'docs-react.trusted_postinstall',
			'docs-react.prepare_hooks',
			'docs-react.materialize_env',
		]),
		contract(
			'docs-react',
			'quality',
			[
				'docs-react.action_pins',
				'docs-react.deploy_env_docs',
				'docs-react.quality.not-applicable',
			],
			'quality',
		),
		contract(
			'docs-react',
			'docs',
			[
				'docs-react.docs_links_test',
				'docs-react.docs_prune_test',
				'docs-react.docs_links',
				'docs-react.docs_prune',
				'docs-react.conventions_sync',
				'docs-react.docs.not-applicable',
			],
			'docs',
		),
		contract(
			'docs-react',
			'react',
			[
				'docs-react.resolve_react_base',
				'docs-react.react_doctor',
				'docs-react.react.not-applicable',
			],
			'react',
		),
	],
	'front-build': [
		supportContract('front-build', [
			'front-build.checkout',
			'front-build.install_pnpm',
			'front-build.setup_node',
			'front-build.setup_just',
			'front-build.install_workspace',
			'front-build.trusted_postinstall',
			'front-build.prepare_hooks',
			'front-build.materialize_env',
		]),
		contract(
			'front-build',
			'front',
			[
				'front-build.front_build',
				'front-build.front_css',
				'front-build.front_font',
				'front-build.front_smoke',
				'front-build.front_react_compiler',
				'front-build.front_runtime_env',
			],
			'front',
		),
	],
	'front-guards': [
		supportContract('front-guards', [
			'front-guards.checkout',
			'front-guards.install_pnpm',
			'front-guards.setup_node',
			'front-guards.setup_just',
			'front-guards.install_workspace',
			'front-guards.trusted_postinstall',
			'front-guards.prepare_hooks',
			'front-guards.materialize_env',
		]),
		contract('front-guards', 'front', ['front-guards.front'], 'front'),
	],
	'front-quality': [
		supportContract('front-quality', [
			'front-quality.checkout',
			'front-quality.install_pnpm',
			'front-quality.setup_node',
			'front-quality.setup_just',
			'front-quality.install_workspace',
			'front-quality.trusted_postinstall',
			'front-quality.prepare_hooks',
			'front-quality.materialize_env',
		]),
		contract(
			'front-quality',
			'front',
			[
				'front-quality.front_typecheck',
				'front-quality.front_lint',
				'front-quality.front_design',
				'front-quality.front_column',
				'front-quality.front_static',
				'front-quality.front_proofs',
				'front-quality.front_vitest_coverage',
			],
			'front',
		),
	],
	'audit-development': [
		contract(
			'audit-development',
			'audit',
			[
				'audit-development.checkout',
				'audit-development.install_pnpm',
				'audit-development.setup_node',
				'audit-development.install_workspace',
				'audit-development.audit',
				'audit-development.fixtures',
			],
			'quality',
		),
	],
	'audit-production': [
		contract(
			'audit-production',
			'audit',
			[
				'audit-production.checkout',
				'audit-production.install_pnpm',
				'audit-production.setup_node',
				'audit-production.install_workspace',
				'audit-production.audit',
				'audit-production.fixtures',
			],
			'quality',
		),
	],
	'api-build': [
		contract(
			'api-build',
			'api',
			[
				'api-build.checkout',
				'api-build.setup_dotnet',
				'api-build.setup_node',
				'api-build.dotnet_restore',
				'api-build.api_test_build',
				'api-build.api_test_stamp',
				'api-build.api_test_upload',
			],
			'api',
		),
	],
	'api-contract': [
		contract(
			'api-contract',
			'api',
			[
				'api-contract.checkout',
				'api-contract.setup_dotnet',
				'api-contract.install_pnpm',
				'api-contract.setup_node',
				'api-contract.setup_just',
				'api-contract.install_workspace',
				'api-contract.restore_tools',
				'api-contract.build_api',
				'api-contract.openapi_drift',
				'api-contract.generate_client',
				'api-contract.client_drift',
				'api-contract.shard_partition',
			],
			'api',
		),
	],
	'e2e-build': [
		contract(
			'e2e-build',
			'e2e',
			[
				'e2e-build.checkout',
				'e2e-build.plan_install_pnpm',
				'e2e-build.plan_setup_node',
				'e2e-build.plan_install_deps',
				'e2e-build.plan',
				'e2e-build.plan_upload',
				'e2e-build.image_tag',
				'e2e-build.image_root',
				'e2e-build.image_fork',
				'e2e-build.setup_buildx',
				'e2e-build.setup_runtime',
				'e2e-build.login',
				'e2e-build.image_reuse',
				'e2e-build.images',
				'e2e-build.trivy_api',
				'e2e-build.trivy_migrate',
				'e2e-build.trivy_front',
				'e2e-build.trivy_report',
				'e2e-build.runtime_guard',
				'e2e-build.upload_images',
			],
			'e2e',
		),
	],
	'e2e-smoke': [
		contract(
			'e2e-smoke',
			'e2e',
			[
				'e2e-smoke.checkout',
				'e2e-smoke.install_pnpm',
				'e2e-smoke.setup_node',
				'e2e-smoke.assert_pins',
				'e2e-smoke.install_dependencies',
				'e2e-smoke.login',
				'e2e-smoke.rerun_guard',
				'e2e-smoke.pull_stack',
				'e2e-smoke.download_images',
				'e2e-smoke.load_images',
				'e2e-smoke.cache_playwright',
				'e2e-smoke.up_stack',
				'e2e-smoke.wait_health',
				'e2e-smoke.playwright',
				'e2e-smoke.report_upload',
				'e2e-smoke.teardown',
			],
			'e2e',
		),
	],
	'e2e-cleanup': [
		contract(
			'e2e-cleanup',
			'e2e',
			[
				'e2e-cleanup.checkout',
				'e2e-cleanup.download_shards',
				'e2e-cleanup.coverage_proof',
				'e2e-cleanup.record_durations',
				'e2e-cleanup.upload_durations',
				'e2e-cleanup.cleanup',
			],
			'e2e',
		),
	],
};

const API_SHARD_COUNT = 8;
const FRONT_VITEST_SHARD_COUNT = 4;
const shardNumbers = (count: number): number[] =>
	Array.from({ length: count }, (_, index) => index + 1);

/** One matrix lane's contract per shard: lane `<id>` needs exactly these steps. */
const matrixJobLaneContracts = Object.fromEntries([
	...shardNumbers(API_SHARD_COUNT).flatMap((shard) => [
		[
			`api/${shard}`,
			[
				contract(
					'api',
					'api',
					[
						'api.checkout',
						'api.setup_dotnet',
						'api.setup_node',
						'api.setup_just',
						'api.download_build',
						'api.materialize_env',
						'api.suite',
						'api.test_results',
					],
					'api',
				),
			],
		],
	]),
	...shardNumbers(FRONT_VITEST_SHARD_COUNT).flatMap((shard) => [
		[
			`front-vitest/${shard}`,
			[
				contract(
					'front-vitest',
					'front',
					[
						'front-vitest.checkout',
						'front-vitest.install_pnpm',
						'front-vitest.setup_node',
						'front-vitest.install_dependencies',
						'front-vitest.trusted_postinstall',
						'front-vitest.prepare_hooks',
						'front-vitest.vitest',
						'front-vitest.report_upload',
					],
					'front',
				),
			],
		],
	]),
]) satisfies JobLaneContracts;

/**
 * The full e2e lane shards six ways (#2494: a planned partition over a single
 * e2e stack image), and the smoke lane is a single job. The shard contracts
 * are matrix-shaped like the API and front-vitest lanes above, so the artifact key set
 * is derived the same way rather than hand-listed.
 */
const e2eMatrixJobLaneContracts = Object.fromEntries(
	[
		[1, 2, 3, 4, 5, 6].map((shard) => [
			`e2e-test/${shard}`,
			[
				contract(
					'e2e-test',
					'e2e',
					[
						'e2e-test.checkout',
						'e2e-test.install_pnpm',
						'e2e-test.setup_node',
						'e2e-test.assert_pins',
						'e2e-test.install_dependencies',
						'e2e-test.login',
						'e2e-test.rerun_guard',
						'e2e-test.pull_stack',
						'e2e-test.download_images',
						'e2e-test.load_images',
						'e2e-test.cache_playwright',
						'e2e-test.up_stack',
						'e2e-test.wait_health',
						'e2e-test.playwright',
						'e2e-test.report_upload',
						'e2e-test.evidence_upload',
						'e2e-test.teardown',
					],
					'e2e',
				),
			],
		]),
	].flat(),
) satisfies JobLaneContracts;

export const EXPECTED_JOB_LANES = {
	...baseJobLaneContracts,
	...matrixJobLaneContracts,
	...e2eMatrixJobLaneContracts,
} satisfies JobLaneContracts;

export const getExpectedJobLanes = (
	jobKey: string,
): JobContract[] | undefined =>
	EXPECTED_JOB_LANES[jobKey as keyof typeof EXPECTED_JOB_LANES];

/**
 * The classifier lanes and event scope that decide whether a job starts at
 * all, derived from the same per-lane contracts the gate validates. The
 * workflow's job-level `if:` and the gate's expected-artifact set are both
 * generated from this map, so a lane cannot be skipped while the gate still
 * expects its evidence (or vice versa).
 */
type JobClassifierGate = {
	lanes: ClassifierLane[];
	event?: ClassifierEvent;
	/**
	 * A job that owns at least one lane without a classifier (and outside the
	 * prerequisite `setup` support lane) has work that is always applicable, so
	 * it may never be skipped: doing so would silently drop that work.
	 */
	alwaysApplicable: boolean;
};

const buildJobClassifierGates = (folds: CiJobFolds = CI_JOB_FOLDS) => {
	const gates: Record<string, JobClassifierGate> = {};
	for (const [key, contracts] of Object.entries(EXPECTED_JOB_LANES) as Array<
		[string, JobContract[]]
	>) {
		const jobId = hostJobIdOf(key.split('/')[0], folds);
		const gate = gates[jobId] ?? { lanes: [], alwaysApplicable: false };
		gates[jobId] = gate;
		for (const contractForLane of contracts) {
			if (
				contractForLane.classifierLane !== undefined &&
				!gate.lanes.includes(contractForLane.classifierLane)
			) {
				gate.lanes.push(contractForLane.classifierLane);
			}
			if (
				contractForLane.classifierLane === undefined &&
				contractForLane.support !== true
			) {
				gate.alwaysApplicable = true;
			}
			if (contractForLane.classifierEvent !== undefined) {
				gate.event = contractForLane.classifierEvent;
			}
		}
	}
	return gates;
};

/** A job may only host lanes that share one event scope, or its gate would drop keys. */
const assertFoldEventScopes = (folds: CiJobFolds): void => {
	for (const [host, fold] of Object.entries(folds)) {
		const scopes = new Set(
			fold.lanes.map(
				(lane) =>
					getExpectedJobLanes(lane)?.find(
						(entry) => entry.classifierEvent !== undefined,
					)?.classifierEvent ?? 'any',
			),
		);
		if (scopes.size > 1) {
			throw new Error(
				`folded job ${host} mixes lanes with different event scopes`,
			);
		}
	}
};

const JOB_CLASSIFIER_GATES = buildJobClassifierGates();

const gatesFor = (folds: CiJobFolds) => {
	if (folds === CI_JOB_FOLDS) {
		return JOB_CLASSIFIER_GATES;
	}
	assertFoldEventScopes(folds);
	return buildJobClassifierGates(folds);
};

/**
 * The single classifier predicate builder. The structure guard uses it to pin
 * every classifier-gated workflow step and job, so the workflow and the gate
 * cannot drift about which lanes or event scope make a lane applicable.
 */
export const classifierCondition = (
	jobId: string,
	lanes: string | readonly string[],
	terms: string[] = [],
): string => {
	const eventScope =
		CENTRAL_EVENT_SCOPED_LANES[
			jobId as keyof typeof CENTRAL_EVENT_SCOPED_LANES
		];
	const laneList = typeof lanes === 'string' ? [lanes] : lanes;
	const laneTerms = laneList.map(
		(lane) => `needs.classify.outputs.${lane} == 'true'`,
	);
	const laneCondition =
		laneTerms.length === 1 ? laneTerms[0] : `(${laneTerms.join(' || ')})`;
	return [
		'always()',
		...(eventScope === undefined ? [] : [eventScope.positive]),
		"needs.classify.result == 'success'",
		laneCondition,
		...terms,
	].join(' && ');
};

/**
 * The exact job-level `if:` a lane job must carry. The structure guard pins
 * the workflow against this string, so moving a gate back to a step (or
 * widening it to `always()`) fails loudly instead of quietly re-running the
 * lane on every event. A job owning an always-applicable lane is unconditional.
 */
export const expectedJobIfExpression = (
	jobId: string,
	folds: CiJobFolds = CI_JOB_FOLDS,
): string => {
	const gate = gatesFor(folds)[jobId];
	if (gate === undefined || gate.lanes.length === 0 || gate.alwaysApplicable) {
		return 'always()';
	}
	return classifierCondition(jobId, gate.lanes);
};

const KNOWN_EVENTS: ReadonlySet<string> = new Set(CENTRAL_CI_EVENTS);

/**
 * The single relevance rule shared by the gate's expected-key set and the
 * per-artifact lane-mode validation. A lane pinned to one event is
 * `not_applicable` on every other event even when the classifier says its specs
 * are relevant, because the workflow scopes the classifier boolean the same way
 * (#2267).
 */
const classifierLaneMode = (
	lane: ClassifierLane,
	classifierEvent: ClassifierEvent | undefined,
	classifierOutputs: Record<string, unknown>,
	eventName: string | undefined,
): LaneResultMode | undefined => {
	const output = classifierOutputs[lane];
	if (output === undefined) {
		return undefined;
	}
	// An unknown event falls back to the classifier boolean (fail closed): only a
	// KNOWN other event may exempt a pinned lane.
	if (
		classifierEvent !== undefined &&
		eventName !== undefined &&
		eventName !== '' &&
		eventName !== classifierEvent
	) {
		return 'not_applicable';
	}
	return output === 'true' ? 'relevant' : 'not_applicable';
};

/**
 * The upstream job keys a run must produce evidence for. A lane whose
 * classifier boolean is false (or whose event does not own it) is skipped at
 * job level, so its artifact is absent by design and its parent result is
 * `skipped`; every other key remains required. A job owning an
 * always-applicable lane is always required. Unknown classifier outputs or an
 * unknown event fail closed to the full key set.
 */
export const expectedUpstreamJobKeys = (
	outputs: Record<string, unknown>,
	eventName: string | undefined,
	folds: CiJobFolds = CI_JOB_FOLDS,
): readonly string[] => {
	const gates = gatesFor(folds);
	const outputsAreLiterals = CLASSIFIER_LANES.every(
		(lane) => outputs[lane] === 'true' || outputs[lane] === 'false',
	);
	if (
		!outputsAreLiterals ||
		eventName === undefined ||
		!KNOWN_EVENTS.has(eventName)
	) {
		return [...EXPECTED_UPSTREAM_JOB_KEYS];
	}
	return EXPECTED_UPSTREAM_JOB_KEYS.filter((key) => {
		const gate = gates[hostJobIdOf(key.split('/')[0], folds)];
		if (
			gate === undefined ||
			gate.lanes.length === 0 ||
			gate.alwaysApplicable
		) {
			return true;
		}
		if (gate.event !== undefined && gate.event !== eventName) {
			return false;
		}
		return gate.lanes.some(
			(lane) =>
				classifierLaneMode(lane, gate.event, outputs, eventName) === 'relevant',
		);
	});
};

// 15 central jobs with a fixed contract (the API build job, the API contract
// job and the thirteen others) + the api shards + four front-vitest shards +
// six full-e2e shards (the smoke lane is one of the fifteen).
const expectedJobLaneContractCount =
	15 + API_SHARD_COUNT + FRONT_VITEST_SHARD_COUNT + 6;
if (Object.keys(EXPECTED_JOB_LANES).length !== expectedJobLaneContractCount) {
	throw new Error('CI job lane contract table has an unexpected job count');
}

const push = (failures: string[], message: string): void => {
	if (!failures.includes(message)) {
		failures.push(message);
	}
};

const isValidExitCode = (value: JsonValue): value is number =>
	typeof value === 'number' && Number.isInteger(value) && value >= 0;

const isValidSignal = (value: JsonValue): value is string | null =>
	value === null || typeof value === 'string';

const isPrerequisiteStep = (id: string): boolean =>
	/\.(checkout|install_pnpm|setup_node|setup_dotnet|setup_just)$/.test(id);

const isFailureOnlyStep = (id: string): boolean =>
	id.endsWith('.report_upload') || id.endsWith('.test_results');

const validateSteps = (
	jobKey: string,
	laneName: string,
	lane: LaneEvidence,
	failures: string[],
): void => {
	const expected = [...lane.expected_steps];
	const rawSteps = Array.isArray(lane.steps) ? lane.steps : [];
	const observed = rawSteps
		.filter(isRecord)
		.map((step) => (typeof step.id === 'string' ? step.id : ''));
	const expectedSet = new Set(expected);
	const observedSet = new Set(observed);

	if (
		expectedSet.size !== expected.length ||
		observedSet.size !== observed.length
	) {
		push(
			failures,
			`${jobKey}/${laneName}: duplicate expected or observed step id`,
		);
	}

	for (const step of expected) {
		if (!observedSet.has(step)) {
			push(failures, `${jobKey}/${laneName}: missing step ${step}`);
		}
	}
	for (const step of observed) {
		if (!expectedSet.has(step)) {
			push(failures, `${jobKey}/${laneName}: unknown step ${step}`);
		}
	}

	for (const rawStep of rawSteps) {
		if (!isRecord(rawStep)) {
			push(failures, `${jobKey}/${laneName}: malformed step evidence`);
			continue;
		}
		const step = rawStep;
		const allowedStepKeys = [
			'id',
			'execution',
			'outcome',
			'exit_code',
			'signal',
		];
		if (Object.keys(step).some((key) => !allowedStepKeys.includes(key))) {
			push(failures, `${jobKey}/${laneName}: unknown step field`);
		}
		if (
			typeof step.id !== 'string' ||
			!['executed', 'skipped'].includes(step.execution) ||
			!['success', 'failure', 'cancelled', 'skipped'].includes(step.outcome)
		) {
			push(failures, `${jobKey}/${laneName}: malformed step evidence`);
			continue;
		}
		if (step.execution === 'skipped' && step.outcome !== 'skipped') {
			push(
				failures,
				`${jobKey}/${laneName}/${step.id}: skipped execution must have skipped outcome`,
			);
		}
		if (step.execution === 'executed' && step.outcome === 'skipped') {
			push(
				failures,
				`${jobKey}/${laneName}/${step.id}: executed step must not have skipped outcome`,
			);
		}
		if (step.exit_code !== undefined && !isValidExitCode(step.exit_code)) {
			push(failures, `${jobKey}/${laneName}/${step.id}: invalid exit_code`);
		}
		if (step.signal !== undefined && !isValidSignal(step.signal)) {
			push(failures, `${jobKey}/${laneName}/${step.id}: invalid signal`);
		}
	}
	if (JSON.stringify(observed) !== JSON.stringify(expected)) {
		push(
			failures,
			`${jobKey}/${laneName}: step order differs from expected_steps`,
		);
	}
};

const validateExactKeys = (
	value: Record<string, unknown>,
	required: string[],
	optional: string[],
	label: string,
	failures: string[],
): void => {
	const allowed = new Set([...required, ...optional]);
	for (const key of Object.keys(value)) {
		if (!allowed.has(key)) {
			push(failures, `${label}: unknown field ${key}`);
		}
	}
	for (const key of required) {
		if (!(key in value)) {
			push(failures, `${label}: missing field ${key}`);
		}
	}
};

const validateFrontReport = (
	value: JsonValue,
	jobKey: string,
	failures: string[],
): void => {
	if (!isRecord(value)) {
		push(failures, `${jobKey}: malformed front nested report`);
		return;
	}
	validateExactKeys(value, ['front'], [], `${jobKey}/report`, failures);
	const front = value.front;
	if (!isRecord(front)) {
		push(failures, `${jobKey}: malformed front report`);
		return;
	}
	validateExactKeys(
		front,
		['non_vitest'],
		[],
		`${jobKey}/report/front`,
		failures,
	);
	const nonVitest = front.non_vitest;
	if (!isRecord(nonVitest)) {
		push(failures, `${jobKey}: malformed non-Vitest report`);
		return;
	}
	validateExactKeys(
		nonVitest,
		['commands', 'ok'],
		[],
		`${jobKey}/report/front/non_vitest`,
		failures,
	);
	if (!Array.isArray(nonVitest.commands) || typeof nonVitest.ok !== 'boolean') {
		push(failures, `${jobKey}: malformed non-Vitest report values`);
		return;
	}
	if (nonVitest.commands.length !== NON_VITEST_COMMANDS.length) {
		push(
			failures,
			`${jobKey}: front report must contain exactly ${NON_VITEST_COMMANDS.length} commands`,
		);
	}
	let allSucceeded = true;
	for (const [index, rawCommand] of nonVitest.commands.entries()) {
		if (!isRecord(rawCommand)) {
			push(failures, `${jobKey}: malformed front report command ${index + 1}`);
			allSucceeded = false;
			continue;
		}
		validateExactKeys(
			rawCommand,
			['id', 'argv', 'execution', 'outcome'],
			['exit_code', 'signal'],
			`${jobKey}/report/command-${index + 1}`,
			failures,
		);
		const expected = NON_VITEST_COMMANDS[index];
		if (
			expected === undefined ||
			rawCommand.id !== expected.id ||
			JSON.stringify(rawCommand.argv) !== JSON.stringify(expected.argv)
		) {
			push(
				failures,
				`${jobKey}: front report command argv differs at ${index + 1}`,
			);
		}
		if (
			rawCommand.execution !== 'executed' ||
			!['success', 'failure', 'cancelled'].includes(String(rawCommand.outcome))
		) {
			push(failures, `${jobKey}: malformed front report command ${index + 1}`);
		}
		if (
			rawCommand.exit_code !== undefined &&
			!isValidExitCode(rawCommand.exit_code)
		) {
			push(failures, `${jobKey}: invalid front report exit_code ${index + 1}`);
		}
		if (rawCommand.signal !== undefined && !isValidSignal(rawCommand.signal)) {
			push(failures, `${jobKey}: invalid front report signal ${index + 1}`);
		}
		if (rawCommand.outcome !== 'success') {
			allSucceeded = false;
		}
	}
	if (nonVitest.ok !== allSucceeded) {
		push(
			failures,
			`${jobKey}: front report ok does not match command outcomes`,
		);
	}
	if (nonVitest.ok !== true) {
		push(
			failures,
			`${jobKey}: relevant front non-Vitest report must declare ok: true`,
		);
	}
};

const validateStrictProvenance = (
	value: JsonObject,
	context: CiLaneResultContext,
	failures: string[],
): void => {
	for (const field of [
		'workflow_path',
		'workflow_ref',
		'workflow_event',
		'artifact_name',
		'artifact_filename',
	] as const) {
		if (typeof value[field] !== 'string' || value[field].length === 0) {
			push(failures, `result artifact has malformed ${field}`);
		}
	}
	if (value.workflow_path !== context.workflowPath) {
		push(failures, 'result artifact workflow path does not match');
	}
	if (value.workflow_ref !== context.workflowRef) {
		push(failures, 'result artifact workflow ref does not match');
	}
	if (value.workflow_event !== context.eventName) {
		push(failures, 'result artifact workflow event does not match');
	}
};

const validateStrictJobIdentity = (
	value: JsonObject,
	job: JsonObject,
	jobKey: string,
	jobId: string,
	context: CiLaneResultContext,
	failures: string[],
): void => {
	const runAttempt = value.run_attempt;
	validateExactKeys(
		job,
		['key', 'id', 'conclusion', 'lanes'],
		['matrix', 'report'],
		`${jobKey}: job`,
		failures,
	);
	const expectedArtifactKey = jobKey.replace('/', '-');
	if (value.artifact_filename !== `${expectedArtifactKey}.json`) {
		push(failures, `${jobKey}: artifact filename does not match job key`);
	}
	if (
		value.artifact_name !==
		`ci-lane-result-${context.runId}-${jsonText(runAttempt)}-${expectedArtifactKey}`
	) {
		push(failures, `${jobKey}: artifact name does not match job key`);
	}
	if (typeof job.conclusion !== 'string') {
		push(failures, `${jobKey}: malformed conclusion`);
	} else if (!['success', 'failure'].includes(job.conclusion)) {
		push(failures, `${jobKey}: unsupported conclusion`);
	}
	if (jobId !== jobKey.split('/')[0]) {
		push(failures, `${jobKey}: job id does not match job key`);
	}
	if (job.matrix !== undefined) {
		if (!jobKey.includes('/') || !isRecord(job.matrix)) {
			push(failures, `${jobKey}: malformed matrix identity`);
		} else {
			validateExactKeys(
				job.matrix,
				['shard'],
				[],
				`${jobKey}: matrix`,
				failures,
			);
		}
	}
};

export function validateCiLaneResult(
	value: JsonValue,
	context: CiLaneResultContext,
	failures?: string[],
): value is CiLaneResult;
export function validateCiLaneResult(
	value: JsonValue,
	runId: number,
	runAttempt: number,
	failures?: string[],
): value is CiLaneResult;
export function validateCiLaneResult(
	value: JsonValue,
	contextOrRunId: CiLaneResultContext | number,
	runAttemptOrFailures: number | string[] = [],
	legacyFailures: string[] = [],
): value is CiLaneResult {
	const strict = typeof contextOrRunId !== 'number';
	const context: CiLaneResultContext = strict
		? contextOrRunId
		: {
				runId: contextOrRunId,
				runAttempt:
					typeof runAttemptOrFailures === 'number' ? runAttemptOrFailures : 0,
				eventSha: '',
				eventName: '',
				workflowPath: '',
				workflowRef: '',
			};
	const failures = Array.isArray(runAttemptOrFailures)
		? runAttemptOrFailures
		: legacyFailures;
	if (!isRecord(value)) {
		push(failures, 'result artifact is not an object');
		return false;
	}
	if (strict) {
		validateExactKeys(
			value,
			[
				'schema_version',
				'run_id',
				'run_attempt',
				'event_sha',
				'workflow_path',
				'workflow_ref',
				'workflow_event',
				'artifact_name',
				'artifact_filename',
				'job',
			],
			[],
			'result artifact',
			failures,
		);
	}
	if (value.schema_version !== 1) {
		push(failures, 'result artifact has an unsupported schema version');
	}
	const runId = value.run_id;
	const runAttempt = value.run_attempt;
	if (
		strict &&
		(typeof runId !== 'number' ||
			!Number.isInteger(runId) ||
			runId < 1 ||
			typeof runAttempt !== 'number' ||
			!Number.isInteger(runAttempt) ||
			runAttempt < 1)
	) {
		push(failures, 'result artifact has malformed run identity');
	}
	// A "re-run failed jobs" attempt only re-uploads the lanes it re-ran, so the
	// gate legitimately consumes artifacts written by earlier attempts of the
	// same run (#2159). Strict mode accepts any attempt from 1 up to the current
	// one; the legacy numeric form keeps the exact-attempt contract.
	const attemptAccepted = strict
		? typeof runAttempt === 'number' && runAttempt <= context.runAttempt
		: runAttempt === context.runAttempt;
	if (runId !== context.runId || !attemptAccepted) {
		push(failures, 'result artifact belongs to another run or attempt');
	}
	if (
		typeof value.event_sha !== 'string' ||
		value.event_sha.length === 0 ||
		(strict && value.event_sha !== context.eventSha)
	) {
		push(failures, 'result artifact has no event_sha');
	}
	if (strict) {
		validateStrictProvenance(value, context, failures);
	}
	const job = value.job;
	if (
		!isRecord(job) ||
		typeof job.key !== 'string' ||
		typeof job.id !== 'string'
	) {
		push(failures, 'result artifact has malformed job identity');
		return false;
	}
	if (strict) {
		validateStrictJobIdentity(value, job, job.key, job.id, context, failures);
	}
	if (job.report !== undefined && job.id !== FRONT_REPORT_JOB_ID) {
		push(
			failures,
			`${job.key}: nested report is only allowed on ${FRONT_REPORT_JOB_ID}`,
		);
	}
	if (!isRecord(job.lanes)) {
		push(failures, `${job.key}: missing lanes`);
		return false;
	}
	if (strict) {
		const contracts = getExpectedJobLanes(job.key);
		if (contracts === undefined) {
			push(failures, `${job.key}: unknown job key`);
		} else {
			const knownLaneNames = new Set(contracts.map((item) => item.lane));
			for (const laneName of Object.keys(job.lanes)) {
				if (!knownLaneNames.has(laneName)) {
					push(failures, `${job.key}: unknown lane ${laneName}`);
				}
			}
		}
		if (job.key.includes('/')) {
			const expectedShard = Number(job.key.split('/')[1]);
			if (!isRecord(job.matrix) || job.matrix.shard !== expectedShard) {
				push(failures, `${job.key}: malformed matrix identity`);
			}
		} else if (job.matrix !== undefined) {
			push(
				failures,
				`${job.key}: non-matrix job must not carry matrix identity`,
			);
		}
	}
	for (const [laneName, lane] of Object.entries(job.lanes)) {
		if (!isRecord(lane)) {
			push(failures, `${job.key}/${laneName}: malformed lane`);
			continue;
		}
		if (!Array.isArray(lane.expected_steps) || !Array.isArray(lane.steps)) {
			push(failures, `${job.key}/${laneName}: missing step arrays`);
			continue;
		}
		if (strict) {
			if (
				typeof lane.mode !== 'string' ||
				!['relevant', 'not_applicable'].includes(lane.mode) ||
				lane.expected_steps.some((step) => typeof step !== 'string')
			) {
				push(
					failures,
					`${job.key}/${laneName}: malformed lane mode or expected_steps`,
				);
			}
			validateExactKeys(
				lane,
				['mode', 'expected_steps', 'steps'],
				[],
				`${job.key}/${laneName}: lane`,
				failures,
			);
		}
		validateSteps(job.key, laneName, lane as LaneEvidence, failures);
	}
	if (strict && job.id === FRONT_REPORT_JOB_ID && isRecord(job.lanes.front)) {
		const front = job.lanes.front as Record<string, unknown>;
		if (front.mode === 'relevant') {
			if (job.report === undefined) {
				push(failures, `${job.key}: missing front nested report`);
			} else {
				validateFrontReport(job.report, job.key, failures);
			}
		} else if (job.report !== undefined) {
			push(
				failures,
				`${job.key}: irrelevant front lane must not include nested report`,
			);
		}
	}
	return failures.length === 0;
}

/**
 * The mode a classifier-gated lane must report. A lane pinned to one event is
 * `not_applicable` on every other event even when the classifier says its specs
 * are relevant, because the workflow scopes the classifier boolean the same way
 * (#2267).
 */
const expectedClassifierMode = (
	contractForLane: JobContract,
	classifierOutputs: Record<string, unknown>,
	eventName: string | undefined,
): LaneResultMode | undefined => {
	const classifierLane = contractForLane.classifierLane;
	if (classifierLane === undefined) {
		return undefined;
	}
	return classifierLaneMode(
		classifierLane,
		contractForLane.classifierEvent,
		classifierOutputs,
		eventName,
	);
};

const validateLaneMode = (
	jobKey: string,
	laneName: string,
	lane: LaneEvidence,
	contractForLane: JobContract,
	failures: string[],
): void => {
	if (!['relevant', 'not_applicable'].includes(lane.mode)) {
		push(failures, `${jobKey}/${laneName}: unknown lane mode`);
		return;
	}
	const expected = new Set(contractForLane.expectedSteps);
	if (new Set(lane.expected_steps).size !== expected.size) {
		push(
			failures,
			`${jobKey}/${laneName}: expected step set differs from contract`,
		);
	}
	for (const step of expected) {
		if (!lane.expected_steps.includes(step)) {
			push(
				failures,
				`${jobKey}/${laneName}: expected step set differs from contract`,
			);
		}
	}
	const byId = new Map(lane.steps.map((step) => [step.id, step]));
	if (lane.mode === 'not_applicable') {
		for (const step of lane.steps) {
			if (step.id === contractForLane.sentinel) {
				if (step.execution !== 'executed' || step.outcome !== 'success') {
					push(failures, `${jobKey}/${laneName}: sentinel did not succeed`);
				}
				continue;
			}
			if (isPrerequisiteStep(step.id)) {
				if (step.execution === 'skipped' && step.outcome === 'skipped') {
					continue;
				}
				if (step.execution !== 'executed' || step.outcome !== 'success') {
					push(
						failures,
						`${jobKey}/${laneName}: prerequisite ${step.id} did not succeed`,
					);
				}
				continue;
			}
			if (step.execution !== 'skipped' || step.outcome !== 'skipped') {
				push(failures, `${jobKey}/${laneName}: non-applicable work executed`);
			}
		}
		if (!byId.has(contractForLane.sentinel)) {
			push(failures, `${jobKey}/${laneName}: missing non-applicable sentinel`);
		}
		return;
	}
	const hasTransportContract = hasE2eTransportContract(
		jobKey,
		lane.expected_steps,
	);
	if (!isValidE2eTransportProfile(jobKey, lane.expected_steps, lane.steps)) {
		const transportFailure =
			jobKey === 'e2e-build'
				? `${jobKey}/${laneName}: e2e-build transport pair must contain exactly one successful executed transport and one skipped transport`
				: `${jobKey}/${laneName}: e2e-test transport profile must contain exactly one successful executed transport group and one skipped transport group`;
		push(failures, transportFailure);
	}

	for (const step of lane.steps) {
		if (!expected.has(step.id)) {
			continue;
		}
		if (
			hasTransportContract &&
			isE2eTransportStep(jobKey, lane.expected_steps, step.id)
		) {
			continue;
		}
		if (step.id === contractForLane.sentinel) {
			if (step.execution !== 'skipped' || step.outcome !== 'skipped') {
				push(
					failures,
					`${jobKey}/${laneName}: relevant sentinel was not skipped`,
				);
			}
			continue;
		}
		if (isFailureOnlyStep(step.id)) {
			if (step.execution === 'executed' && step.outcome !== 'success') {
				push(
					failures,
					`${jobKey}/${laneName}: failure-only diagnostic did not complete successfully`,
				);
			}
			continue;
		}
		if (step.execution !== 'executed' || step.outcome !== 'success') {
			push(
				failures,
				`${jobKey}/${laneName}: relevant step ${step.id} did not succeed`,
			);
		}
	}
};

const contractFor = (jobKey: string): JobContract[] => {
	const contracts = getExpectedJobLanes(jobKey);
	return contracts ?? [];
};

/**
 * Keeps, per lane key, only the artifact written by the highest attempt of the
 * run (#2159). A partial re-run leaves older attempts' artifacts for the lanes
 * it did not re-run, and supersedes the older artifact of every lane it did.
 * Superseded artifacts are dropped before validation; the retained ones are
 * still validated exactly as before. Containers that do not parse as
 * `ci-lane-result-<run>-<attempt>-<lane>` for this run are kept untouched so
 * the strict validation rejects them, as do two artifacts for the same lane
 * and attempt.
 */
export const selectLatestAttemptContainers = (
	containers: string[],
	runId: number,
): Set<string> => {
	const prefix = new RegExp(`^ci-lane-result-${runId}-([1-9][0-9]*)-(.+)$`);
	const latest = new Map<string, number>();
	const parsed = containers.map((container) => {
		const match = typeof container === 'string' ? prefix.exec(container) : null;
		if (match === null) {
			return undefined;
		}
		const attempt = Number(match[1]);
		latest.set(match[2], Math.max(latest.get(match[2]) ?? 0, attempt));
		return { lane: match[2], attempt };
	});
	return new Set(
		containers.filter((_container, index) => {
			const entry = parsed[index];
			return entry === undefined || entry.attempt === latest.get(entry.lane);
		}),
	);
};

export const selectLatestAttemptArtifacts = (
	observations: ObservedArtifact[],
	runId: number,
): ObservedArtifact[] => {
	const kept = selectLatestAttemptContainers(
		observations.map((observation) => observation?.container),
		runId,
	);
	return observations.filter((observation) => kept.has(observation?.container));
};

/**
 * The artifact keys a run must supply: derived from the classifier when it is
 * healthy, and the full key set otherwise so a broken classifier can never
 * shrink the evidence the gate demands.
 */
const expectedKeysForRun = (
	classifier: AggregateInput['classifier'],
	eventName: string | undefined,
): readonly string[] =>
	classifier.result === 'success'
		? expectedUpstreamJobKeys(classifier.outputs, eventName)
		: EXPECTED_UPSTREAM_JOB_KEYS;

/**
 * Each parent job result must agree with the derived expectations: a relevant
 * lane is `success`, a classifier-inapplicable lane is `skipped`. Anything
 * else (including a skipped relevant lane) fails closed.
 */
export const validateCentralParentResults = (
	centralResults: Record<string, string>,
	expectedKeys: readonly string[],
	failures: string[],
	folds: CiJobFolds = CI_JOB_FOLDS,
): void => {
	const parents = centralParentKeys(folds);
	for (const key of parents) {
		const expected = parentIsExpected(key, expectedKeys, folds);
		const actual = centralResults[key];
		if (expected && actual !== 'success') {
			push(
				failures,
				`central parent ${key} must be success (found ${actual ?? 'missing'})`,
			);
		}
		if (!expected && actual !== 'skipped') {
			push(
				failures,
				`central parent ${key} must be skipped because the classifier made it not applicable (found ${actual ?? 'missing'})`,
			);
		}
	}
	for (const key of Object.keys(centralResults)) {
		if (!parents.includes(key)) {
			push(failures, `unknown central parent result ${key}`);
		}
	}
};

export const aggregateCiGate = (input: AggregateInput): AggregateResult => {
	const failures: string[] = [];
	const expectedKeys = [
		...expectedKeysForRun(input.classifier, input.event_name),
	];
	const records = input.records;
	const observations =
		input.observed_artifacts === undefined
			? undefined
			: selectLatestAttemptArtifacts(input.observed_artifacts, input.run_id);
	// Filenames carry no attempt, so with observations the exact-set check runs
	// over the retained artifacts rather than over every downloaded attempt.
	let artifactFilenames = input.artifact_filenames;
	if (observations !== undefined && artifactFilenames !== undefined) {
		artifactFilenames = observations.map((observation) => observation.filename);
	}
	const observedKeys: string[] = [];
	const strictContext =
		input.event_sha !== undefined &&
		input.event_name !== undefined &&
		input.workflow_path !== undefined &&
		input.workflow_ref !== undefined
			? {
					runId: input.run_id,
					runAttempt: input.run_attempt,
					eventSha: input.event_sha,
					eventName: input.event_name,
					workflowPath: input.workflow_path,
					workflowRef: input.workflow_ref,
				}
			: undefined;
	if (strictContext && artifactFilenames !== undefined) {
		const expectedFilenames = expectedKeys.map(
			(key) => `${key.replace('/', '-')}.json`,
		);
		if (
			artifactFilenames.length !== expectedFilenames.length ||
			new Set(artifactFilenames).size !== artifactFilenames.length ||
			artifactFilenames.some(
				(filename) => !expectedFilenames.includes(filename),
			) ||
			expectedFilenames.some(
				(filename) => !artifactFilenames?.includes(filename),
			)
		) {
			push(
				failures,
				'exact result artifact filename set is missing, renamed, duplicated, or unknown',
			);
		}
	}
	if (strictContext && observations === undefined) {
		push(
			failures,
			'observed artifact container/filename/path associations are required',
		);
	}
	if (strictContext && observations !== undefined) {
		const seenContainers = new Set<string>();
		const seenPaths = new Set<string>();
		for (const observation of observations) {
			if (
				!isRecord(observation) ||
				typeof observation.container !== 'string' ||
				typeof observation.filename !== 'string' ||
				typeof observation.file_path !== 'string' ||
				!('record' in observation)
			) {
				push(failures, 'malformed observed artifact association');
				continue;
			}
			if (seenContainers.has(observation.container)) {
				push(
					failures,
					`duplicate observed artifact container ${observation.container}`,
				);
			}
			seenContainers.add(observation.container);
			if (seenPaths.has(observation.file_path)) {
				push(
					failures,
					`duplicate observed artifact path ${observation.file_path}`,
				);
			}
			seenPaths.add(observation.file_path);
			if (
				observation.file_path !==
				`${observation.container}/${observation.filename}`
			) {
				push(
					failures,
					`observed artifact path does not bind container and filename: ${observation.file_path}`,
				);
			}
		}
		if (observations.length !== expectedKeys.length) {
			push(
				failures,
				`expected exactly ${expectedKeys.length} observed artifacts`,
			);
		}
	}

	if (input.classifier.result !== 'success') {
		push(
			failures,
			`classifier result must be success (found ${input.classifier.result})`,
		);
	}
	if (input.central_results !== undefined) {
		validateCentralParentResults(input.central_results, expectedKeys, failures);
	}
	for (const lane of CLASSIFIER_LANES) {
		if (
			input.classifier.outputs[lane] !== 'true' &&
			input.classifier.outputs[lane] !== 'false'
		) {
			push(failures, `classifier output ${lane} must be literal true or false`);
		}
	}
	const inputRecords =
		observations === undefined
			? records
			: observations.map((observation) => observation.record);
	if (
		!Array.isArray(inputRecords) ||
		inputRecords.length !== expectedKeys.length
	) {
		push(
			failures,
			`expected exactly ${expectedKeys.length} upstream result artifacts`,
		);
	}

	const seen = new Set<string>();
	for (const [index, raw] of inputRecords.entries()) {
		const recordFailures: string[] = [];
		const valid = strictContext
			? validateCiLaneResult(raw, strictContext, recordFailures)
			: validateCiLaneResult(
					raw,
					input.run_id,
					input.run_attempt,
					recordFailures,
				);
		if (!valid) {
			for (const failure of recordFailures) {
				push(failures, failure);
			}
			continue;
		}
		const record = raw as CiLaneResult;
		if (strictContext && observations !== undefined) {
			const observation = observations[index];
			if (observation === undefined) {
				push(failures, 'missing observed artifact association');
			} else {
				if (observation.container !== record.artifact_name) {
					push(
						failures,
						`${record.job.key}: observed artifact container does not match record identity`,
					);
				}
				if (observation.filename !== record.artifact_filename) {
					push(
						failures,
						`${record.job.key}: observed artifact filename does not match record identity`,
					);
				}
			}
		}
		const key = record.job.key;
		observedKeys.push(key);
		if (seen.has(key)) {
			push(failures, `duplicate upstream result ${key}`);
		}
		seen.add(key);
		if (!expectedKeys.includes(key as UpstreamJobKey)) {
			push(failures, `unknown upstream result ${key}`);
			continue;
		}
		const expectedId = key.split('/')[0];
		if (record.job.id !== expectedId) {
			push(failures, `${key}: job id must be ${expectedId}`);
		}
		if (key.includes('/')) {
			const expectedShard = Number(key.split('/')[1]);
			if (
				!isRecord(record.job.matrix) ||
				record.job.matrix.shard !== expectedShard ||
				Object.keys(record.job.matrix).length !== 1
			) {
				push(
					failures,
					`${key}: matrix identity does not match the expected shard`,
				);
			}
		} else if (record.job.matrix !== undefined) {
			push(failures, `${key}: non-matrix job must not carry matrix identity`);
		}
		const contracts = contractFor(key);
		const expectedLaneNames = new Set(contracts.map((item) => item.lane));
		for (const laneName of Object.keys(record.job.lanes)) {
			if (!expectedLaneNames.has(laneName)) {
				push(failures, `${key}: unknown lane ${laneName}`);
			}
		}
		for (const laneContract of contracts) {
			const lane = record.job.lanes[laneContract.lane];
			if (lane === undefined) {
				push(failures, `${key}: missing lane ${laneContract.lane}`);
				continue;
			}
			validateLaneMode(key, laneContract.lane, lane, laneContract, failures);
			const expectedMode = expectedClassifierMode(
				laneContract,
				input.classifier.outputs,
				input.event_name,
			);
			if (expectedMode !== undefined && lane.mode !== expectedMode) {
				push(
					failures,
					`${key}/${laneContract.lane}: lane mode does not match classifier output`,
				);
			}
		}
		const result =
			input.central_results?.[key] ?? record.job.conclusion ?? 'success';
		if (result !== 'success') {
			push(failures, `${key}: central result is ${result}`);
		}
	}

	for (const key of expectedKeys) {
		if (!seen.has(key)) {
			push(failures, `missing upstream result ${key}`);
		}
	}

	return {
		ok: failures.length === 0,
		expected_keys: expectedKeys,
		observed_keys: observedKeys,
		failures,
	};
};

type ArtifactRead = {
	records: JsonValue[];
	filenames: string[];
	observed_artifacts: ObservedArtifact[];
	failures: string[];
};

export const readRecords = (directory: string, runId: number): ArtifactRead => {
	const records: JsonValue[] = [];
	const filenames: string[] = [];
	const observed_artifacts: ObservedArtifact[] = [];
	const failures: string[] = [];
	let entries;
	try {
		entries = readdirSync(directory, { withFileTypes: true });
	} catch (error) {
		return {
			records,
			filenames,
			observed_artifacts,
			failures: [`unable to read result artifact directory: ${String(error)}`],
		};
	}
	// Superseded (lower-attempt) containers are neither read nor validated, so a
	// corrupt artifact of an attempt that a later attempt re-ran cannot fail the gate.
	const retained = selectLatestAttemptContainers(
		entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name),
		runId,
	);
	for (const entry of entries) {
		if (entry.isDirectory() && !retained.has(entry.name)) {
			continue;
		}
		if (!entry.isDirectory()) {
			if (entry.isFile() && entry.name.endsWith('.json')) {
				failures.push(
					`${entry.name}: result artifacts must retain container directories`,
				);
			}
			continue;
		}
		const container = entry.name;
		const artifactDirectory = path.join(directory, container);
		const files = readdirSync(artifactDirectory, {
			withFileTypes: true,
		}).filter((child) => child.isFile() && child.name.endsWith('.json'));
		if (files.length !== 1) {
			failures.push(`${container}: expected exactly one JSON artifact file`);
			continue;
		}
		const filename = files[0].name;
		const filePath = `${container}/${filename}`;
		filenames.push(filename);
		try {
			const record: JsonValue = JSON.parse(
				readFileSync(path.join(artifactDirectory, filename), 'utf8'),
			);
			records.push(record);
			observed_artifacts.push({
				container,
				filename,
				file_path: filePath,
				record,
			});
		} catch (error) {
			failures.push(`${filePath}: malformed JSON artifact: ${String(error)}`);
		}
	}
	return { records, filenames, observed_artifacts, failures };
};

if (isDirectRun(import.meta.url)) {
	const directory = process.argv[2] ?? 'ci-results';
	const runId = Number(process.env.GITHUB_RUN_ID ?? 0);
	const read = readRecords(directory, runId);
	const aggregateInput = {
		run_id: runId,
		run_attempt: Number(process.env.GITHUB_RUN_ATTEMPT ?? 1),
		event_sha: process.env.GITHUB_SHA ?? '',
		event_name: process.env.GITHUB_EVENT_NAME ?? '',
		workflow_path: process.env.CI_WORKFLOW_PATH ?? '',
		workflow_ref: process.env.CI_WORKFLOW_REF ?? '',
		classifier: {
			result: process.env.CI_CLASSIFIER_RESULT ?? 'success',
			outputs: JSON.parse(process.env.CI_CLASSIFIER_OUTPUTS ?? '{}'),
		},
		records: read.records,
		artifact_filenames: read.filenames,
		observed_artifacts: read.observed_artifacts,
	} satisfies AggregateInput;
	const result =
		process.env.CI_CENTRAL_RESULTS === undefined
			? aggregateCiGate(aggregateInput)
			: aggregateCiGate({
					...aggregateInput,
					central_results: JSON.parse(process.env.CI_CENTRAL_RESULTS),
				});
	for (const failure of read.failures) {
		push(result.failures, failure);
	}
	result.ok = result.failures.length === 0;
	console.log(JSON.stringify(result));
	if (!result.ok) {
		process.exit(1);
	}
}
