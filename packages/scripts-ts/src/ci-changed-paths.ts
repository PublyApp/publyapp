import { appendFileSync } from 'node:fs';
import process from 'node:process';

import {
	CERTIFYING_WORKFLOW_PATH,
	certifyDevelopPushFromEnvironment,
	isDevelopPush,
} from './ci-develop-push-certification.ts';
import type { PushCertification } from './ci-develop-push-certification.ts';
import { ghText } from './ci-gh-api.ts';
import { LANE_OUTPUTS } from './ci-lane-outputs.ts';
import type { LaneOutput, LaneOutputMap } from './ci-lane-outputs.ts';
import {
	ALWAYS_RUN_LANES,
	certifyQueueFromEnvironment,
} from './ci-queue-certification.ts';
import type { QueueCertification } from './ci-queue-certification.ts';
import { DEFAULT_QUEUE_PORTS } from './ci-queue-gate.ts';
import { isDirectRun } from './is-direct-run.ts';

export { LANE_OUTPUTS } from './ci-lane-outputs.ts';
export type { LaneOutput, LaneOutputMap } from './ci-lane-outputs.ts';

export const CI_CLASSIFIER_ABI_VERSION = 2;

export type ClassifyLanesResult = {
	outputs: LaneOutputMap;
	reason: string;
};

/** Every lane at one value. `classifyLanes` itself may still mix lanes. */
const allLanes = (value: LaneOutputMap[LaneOutput]): LaneOutputMap =>
	Object.fromEntries(
		LANE_OUTPUTS.map((lane) => [lane, value]),
	) as LaneOutputMap;

export const LANE_PATTERNS = {
	quality:
		'^(\\.github/workflows/|\\.github/actions/|\\.github/CODEOWNERS$|\\.oxlintrc\\.json$|\\.oxfmtrc\\.json$|\\.gitignore$|knip\\.ts$|packages/scripts-ts/|packages/lint-ts/|packages/shared-ts/|packages/client-ts/|packages/_tsconfig/|apps/front/|apps/api/|apps/apphost/|packages/lint-cs/|packages/scripts-cs/|turbo\\.json$|pnpm-lock\\.yaml$|pnpm-workspace\\.yaml$|quality\\.config\\.json$|package\\.json$|\\.npmrc$|justfile$|PublyApp\\.slnx$|Directory\\.Build\\.(props|targets)$|Directory\\.Packages\\.props$|global\\.json$|\\.config/dotnet-tools\\.json$|\\.gitattributes$|docker-compose.*\\.ya?ml$|compose.*\\.ya?ml$|dokploy\\.yml$|\\.env\\.example$|docs/guides/dependency-health\\.md$|docs/deployment/first-deploy-runbook\\.md$)',
	front:
		'^(apps/front/|packages/shared-ts/|packages/client-ts/|packages/_tsconfig/|packages/scripts-ts/|turbo\\.json$|\\.github/workflows/|\\.github/actions/|pnpm-lock\\.yaml$|pnpm-workspace\\.yaml$|package\\.json$|\\.npmrc$)',
	api: '^(apps/api/|apps/apphost/|packages/client-ts/|packages/shared-ts/|packages/lint-cs/|packages/scripts-cs/|packages/scripts-ts/src/((shard-api-tests|test-api-shard|ci-api-build-stamp|api-test-selection|api-test-timings|gen-api-test-timings|weighted-shard-plan|ci-changed-paths)\\.(ts|test\\.ts)|generated/api-test-timings\\.json)$|\\.config/dotnet-tools\\.json$|Directory\\.Build\\.props$|Directory\\.Build\\.targets$|Directory\\.Packages\\.props$|global\\.json$|justfile$|PublyApp\\.slnx$|\\.gitattributes$|\\.github/workflows/)',
	e2e: '^(apps/front/|apps/api/|apps/apphost/|packages/client-ts/|packages/shared-ts/|packages/_tsconfig/|packages/lint-cs/|packages/scripts-cs/|\\.dockerignore$|\\.config/dotnet-tools\\.json$|Directory\\.Build\\.(props|targets)$|Directory\\.Packages\\.props$|global\\.json$|package\\.json$|pnpm-lock\\.yaml$|pnpm-workspace\\.yaml$|turbo\\.json$|packages/scripts-ts/src/ci/|packages/scripts-ts/src/(ci-e2e-[^/]+|weighted-shard-plan[^/]*)\\.ts$|apps/front/Dockerfile$|apps/api/Dockerfile$|apps/front/docker-compose\\.test\\.yml$|apps/front/docker-compose\\.fork-overlay\\.yml$|apps/front/compose.*\\.ya?ml$|docker-compose.*\\.ya?ml$|compose.*\\.ya?ml$|dokploy\\.yml$|\\.env\\.example$|traefik/|toxiproxy/|\\.github/workflows/)',
	docs: '^(docs/|CONTRIBUTING\\.md$|CLAUDE\\.md$|AGENTS\\.md$|DESIGN\\.md$|CLA\\.md$|CLA-SIGNATURES\\.md$|README\\.md$|package\\.json$|packages/scripts-ts/src/(check-doc-links|audit-docs-prune|conventions-sync)\\.(ts|test\\.ts)$|\\.github/workflows/)',
	react:
		'^(apps/front/|apps/mobile/|doctor\\.config\\.json$|packages/shared-ts/|packages/client-ts/|packages/_tsconfig/|packages/scripts-ts/|\\.github/workflows/|turbo\\.json$|pnpm-lock\\.yaml$|pnpm-workspace\\.yaml$|package\\.json$|\\.npmrc$)',
} satisfies Record<LaneOutput, string>;

// Changed-path classifier for the #1017 aggregate CI gates (front-e2e.yml,
// front-ci.yml, openapi-spec-drift.yml, docs-archive.yml). Each workflow's
// cheap `changes` job shells out to this script instead of inlining the
// logic, so the decision that controls whether the heavy jobs run is a real,
// unit-tested function rather than untested bash embedded in YAML.
//
// THE FAILURE MODE THIS EXISTS TO CLOSE
// --------------------------------------
// GitHub's "List pull request files" endpoint returns at most 3,000 entries,
// full stop — `gh api --paginate` follows every page GitHub offers, but it
// cannot make the endpoint hand back a 3,001st file. A pull request above
// that ceiling gets a VALID, SUCCESSFUL, TRUNCATED response. If a relevant
// file sits outside the returned set, naive pattern matching finds nothing,
// reports "not relevant", the heavy job is skipped, and the aggregate gate
// (which correctly treats "skipped" as a pass) reports green — a required
// check certifying nothing.
//
// classifyRelevance() closes that hole by comparing the fetched file count
// against the pull request's own reported `changed_files` total. Any
// mismatch — truncation, an empty response, a non-numeric total — means the
// complete list cannot be established, and the classifier fails closed by
// reporting the workflow relevant (run everything) rather than guessing.

/**
 * Pure decision function: given a pull request event's changed-file
 * evidence and this workflow's relevance pattern, decides whether the heavy
 * jobs should run.
 *
 * @param {{
 *   eventName: string,
 *   files: unknown,
 *   changedFilesTotal: unknown,
 *   pattern: string,
 * }} input
 * @returns {{ relevant: boolean, reason: string }}
 */
export const classifyRelevance = ({
	// @ts-expect-error rung-0: add proper type in later rung
	eventName,
	// @ts-expect-error rung-0: add proper type in later rung
	files,
	// @ts-expect-error rung-0: add proper type in later rung
	changedFilesTotal,
	// @ts-expect-error rung-0: add proper type in later rung
	pattern,
}) => {
	if (eventName === 'merge_group') {
		return {
			relevant: true,
			// A merge_group event evaluates a merge-queue entry, not an open
			// pull request: GitHub does not expose a per-file diff for it (no
			// `pull_request.number` to list files against), so there is nothing
			// this classifier could pattern-match. Almost certainly correct to
			// run everything rather than guess: a merge-queue entry is, by
			// definition, about to be merged, so treating it as relevant by
			// construction fails closed the same way an unverifiable pull
			// request diff already does below.
			reason:
				'merge_group event: there is no per-file diff to evaluate for a merge-queue entry (GitHub exposes no pull-request file list for this event), so the workflow is treated as relevant by construction rather than guessed at',
		};
	}

	if (eventName !== 'pull_request') {
		return {
			relevant: true,
			reason:
				'non-pull_request event (e.g. push); a push run has no pull-request file list to evaluate, and a workflow may be triggered on push WITHOUT a paths: filter (front-ci.yml is, on develop, since #1920), so everything runs — failing closed rather than assuming the trigger already narrowed it',
		};
	}

	if (!Array.isArray(files)) {
		return {
			relevant: true,
			reason:
				'changed-file list is not an array (missing or malformed API response); the complete list cannot be established, so failing closed by running everything',
		};
	}

	if (
		typeof changedFilesTotal !== 'number' ||
		!Number.isFinite(changedFilesTotal) ||
		changedFilesTotal < 0
	) {
		return {
			relevant: true,
			reason:
				"the pull request's reported changed_files total is missing or not a valid non-negative number; completeness cannot be verified, so failing closed by running everything",
		};
	}

	if (files.length !== changedFilesTotal) {
		return {
			relevant: true,
			reason: `fetched ${files.length} changed file(s) but the pull request reports ${changedFilesTotal} — the list is incomplete (this is exactly what GitHub's 3,000-file "List pull request files" ceiling produces), so failing closed by running everything`,
		};
	}

	const regex = new RegExp(pattern);
	const matched = files.some((file) => regex.test(file));

	return {
		relevant: matched,
		reason: matched
			? 'at least one changed file matched the relevant path groups'
			: 'the complete changed-file list was verified (fetched count matches the PR total) and no file matched the relevant path groups',
	};
};

export const classifyLanes = ({
	eventName,
	ref,
	files,
	changedFilesTotal,
	pushCertification,
	queueCertification,
}: {
	eventName: string;
	ref: string;
	files: unknown;
	changedFilesTotal: unknown;
	/**
	 * The develop-push certification the CLI resolved for this run (#2604).
	 * Absent for every other event; a `certified: false` result leaves the
	 * ordinary fail-closed path below in charge (every lane runs).
	 */
	pushCertification?: PushCertification;
	/**
	 * #2710: the merge-queue lanes a green pull-request run already proved on
	 * identical inputs. Only a merge_group run honours it; the gate re-derives
	 * it independently, so a lane skipped here without proof fails the gate.
	 */
	queueCertification?: QueueCertification;
}): ClassifyLanesResult => {
	// #2604: a develop push whose exact commit the merge queue already ran
	// green skips every heavy lane. The proof is the merge_group run, never
	// the push itself; any doubt upstream is `certified: false` and runs all.
	// The ref is checked here too, not only where the certification is
	// decided: a caller that hands in a certified object on any other ref
	// must still run every lane.
	if (isDevelopPush(eventName, ref) && pushCertification?.certified === true) {
		return {
			outputs: allLanes('false'),
			reason: `certified develop push: ${pushCertification.reason}; every lane is skipped because a merge_group run of ${CERTIFYING_WORKFLOW_PATH} already succeeded on this exact commit, which that run checked at least as thoroughly`,
		};
	}
	const outputs = allLanes('false');
	const reasons: string[] = [];
	for (const lane of LANE_OUTPUTS) {
		const result = classifyRelevance({
			eventName,
			files,
			changedFilesTotal,
			pattern: LANE_PATTERNS[lane],
		});
		const certified =
			eventName === 'merge_group' &&
			!ALWAYS_RUN_LANES.includes(lane) &&
			queueCertification?.certifiedLanes.includes(lane) === true;
		outputs[lane] = result.relevant && !certified ? 'true' : 'false';
		reasons.push(`${lane}=${outputs[lane]}: ${result.reason}`);
	}
	return { outputs, reason: reasons.join('; ') };
};

/**
 * Strictly parses `gh api ... --jq '.changed_files'` raw stdout into a
 * non-negative integer, or `undefined` when the value cannot be trusted.
 *
 * This is the exact boundary a round-2 review found broken: `gh --jq` on a
 * missing property (or literal `null`) exits 0 with EMPTY stdout, and naive
 * `Number('')` evaluates to `0` — a fabricated, valid-looking total that
 * would make `classifyRelevance()` believe a truncated or missing signal was
 * a genuinely empty PR. Only a string matching `^\d+$` (no sign, no
 * decimal, no exponent, not empty, not "null") is trusted; anything else
 * returns `undefined`, which `classifyRelevance()` already treats as
 * "completeness cannot be verified" and fails closed to relevant=true.
 *
 * @param {string} raw
 * @returns {number | undefined}
 */
// @ts-expect-error rung-0: add proper type in later rung
export const parseChangedFilesTotal = (raw) => {
	const trimmed = String(raw).trim();

	if (!/^\d+$/.test(trimmed)) {
		return undefined;
	}

	const value = Number(trimmed);

	if (Number.isSafeInteger(value)) {
		return value;
	}
	return undefined;
};

if (isDirectRun(import.meta.url)) {
	const args = process.argv.slice(2);
	const laneMode = args[0] === '--lanes';
	const pattern = laneMode ? undefined : args[0];

	if (!pattern && !laneMode) {
		console.error(
			'Usage: node packages/scripts-ts/src/ci-changed-paths.ts <regex-pattern> | --lanes',
		);
		process.exit(1);
	}

	const eventName = process.env.GITHUB_EVENT_NAME ?? '';
	const ref = process.env.GITHUB_REF ?? '';

	// #2604: on the lane classifier, a push resolves the merge-queue
	// certification before any file evidence is read. It never throws: an
	// unreadable run list is `certified: false`, which runs every lane.
	const pushCertification =
		eventName === 'push' && laneMode
			? certifyDevelopPushFromEnvironment()
			: undefined;
	if (pushCertification !== undefined) {
		console.log(`push certification: ${JSON.stringify(pushCertification)}`);
	}

	// #2710: a merge_group run resolves the pull-request proofs; never throws.
	const queueCertification =
		eventName === 'merge_group' && laneMode
			? certifyQueueFromEnvironment(process.env, DEFAULT_QUEUE_PORTS)
			: undefined;
	if (queueCertification !== undefined) {
		console.log(`queue certification: ${JSON.stringify(queueCertification)}`);
	}

	let files: string[] = [];
	// undefined (not 0) by default: absent evidence must read as "unverified",
	// never as a fabricated zero. classifyRelevance() already fails closed on
	// a non-number changedFilesTotal.
	let changedFilesTotal;

	if (eventName === 'pull_request') {
		const repo = process.env.GH_REPO;
		const prNumber = process.env.PR_NUMBER;

		if (!repo || !prNumber) {
			throw new Error(
				'GH_REPO and PR_NUMBER must be set in the environment for a pull_request event.',
			);
		}

		// Two independent signals: the PR's own idea of how many files changed
		// (from the PR resource itself, not the paginated files list), and the
		// actual enumerated list. Disagreement between them is the truncation
		// signal classifyRelevance() checks for.
		//
		// `gh api --jq` on a missing property (or a literal `null`) exits 0
		// with EMPTY stdout — parseChangedFilesTotal() is the strict boundary
		// that keeps that from becoming a fabricated `0` via blind `Number()`.
		const changedFilesTotalRaw = ghText([
			`repos/${repo}/pulls/${prNumber}`,
			'--jq',
			'.changed_files',
		]);
		changedFilesTotal = parseChangedFilesTotal(changedFilesTotalRaw);

		const filesOutput = ghText([
			'--paginate',
			`repos/${repo}/pulls/${prNumber}/files`,
			'--jq',
			'.[].filename',
		]);

		files = filesOutput
			.split('\n')
			.map((line) => line.trim())
			.filter((line) => line.length > 0);
	}

	const githubOutput = process.env.GITHUB_OUTPUT;

	if (pattern !== undefined) {
		const { relevant, reason } = classifyRelevance({
			eventName,
			files,
			changedFilesTotal,
			pattern,
		});
		console.log(`relevant=${relevant} (${reason})`);
		if (githubOutput) {
			appendFileSync(githubOutput, `relevant=${relevant}\n`);
		}
		process.exit(0);
	}

	const { outputs, reason } = classifyLanes({
		eventName,
		ref,
		files,
		changedFilesTotal,
		pushCertification,
		queueCertification,
	});
	console.log(JSON.stringify({ outputs, reason }));
	if (githubOutput) {
		for (const lane of LANE_OUTPUTS) {
			appendFileSync(githubOutput, `${lane}=${outputs[lane]}\n`);
		}
	}
}
