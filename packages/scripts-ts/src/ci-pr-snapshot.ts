import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';

import { execFileGh, ghJson as sharedGhJson } from './ci-gh-api.ts';
import { isDirectRun } from './is-direct-run.ts';

export type PrSnapshotInput = {
	pr_number: number;
	head_sha: string;
	base_ref_name: string;
	potential_merge_commit_oid: string;
	body: string;
	is_draft: boolean;
	event_name: string;
	event_sha: string;
	workflow_path: string;
	workflow_id: number;
	workflow_action: string;
	run_id: number;
	run_attempt: number;
	/**
	 * Additive content identity of the event and live merge commits (#2216).
	 * External consumers apply the same content rule as the gate: same head
	 * (second parent), same base tip (first parent), same tree.
	 */
	event_merge_tree?: string;
	event_merge_parents?: string[];
	potential_merge_tree?: string;
	potential_merge_parents?: string[];
};

/**
 * Content identity of a merge commit: the tree it records and its parents
 * (first parent = base tip, second parent = PR head). Two merge commits with
 * the same tree and parents are the same merge even when GitHub minted a new
 * object id for them (#2216).
 */
export type MergeCommitContent = {
	tree: string;
	parents: string[];
};

export type LivePotentialMergeCommit = {
	oid?: string;
	tree?: { oid?: string } | null;
	parents?: { nodes?: Array<{ oid?: string } | null> | null } | null;
};

export type LivePrSnapshotBinding = {
	pr: {
		headRefOid: string;
		baseRefName: string;
		potentialMergeCommit?: LivePotentialMergeCommit | null;
		body?: string | null;
		isDraft: boolean;
	};
	run: {
		head_sha: string;
		path: string;
		workflow_id: number;
		event: string;
		id: number;
		run_attempt: number;
	};
	eventSha: string;
	/**
	 * Tree and parents of the event merge commit (`GITHUB_SHA`). Only consulted
	 * when the event SHA differs from the live potential merge commit's oid.
	 */
	eventMergeCommit?: MergeCommitContent | null;
	eventName?: string;
	runId: number;
	runAttempt: number;
};

export type LivePrRecord = {
	headRefOid: string;
	baseRefName: string;
	mergeOid: string;
	mergeTree?: string;
	mergeParents?: string[];
	body: string;
	isDraft: boolean;
};

const sameParents = (a: string[], b: string[]): boolean =>
	a.length === b.length && a.every((oid, index) => oid === b[index]);

const isSameMergeContent = (before: LivePrRecord, after: LivePrRecord) =>
	before.mergeTree !== undefined &&
	before.mergeParents !== undefined &&
	before.mergeTree === after.mergeTree &&
	after.mergeParents !== undefined &&
	sameParents(before.mergeParents, after.mergeParents);

export const liveMergeCommitContent = (
	commit: LivePotentialMergeCommit | null | undefined,
): MergeCommitContent | undefined => {
	const tree = commit?.tree?.oid;
	const parents = (commit?.parents?.nodes ?? []).map((node) => node?.oid);
	if (!tree || parents.some((oid) => !oid)) {
		return undefined;
	}
	return { tree, parents: parents as string[] };
};

/**
 * Binds the event merge commit to the live potential merge commit by content
 * rather than object id. GitHub recreates the test merge commit (new oid, new
 * timestamp) on ready_for_review, description edits and similar events without
 * changing what is being merged; a re-run keeps the old event SHA, so an
 * oid-equality check could never recover (#2216). A real head move or base move
 * still changes the parents, and any content change changes the tree.
 */
const assertEventMergeMatchesLive = (
	eventSha: string,
	mergeOid: string,
	event: MergeCommitContent | null | undefined,
	live: MergeCommitContent | undefined,
	headRefOid: string,
): void => {
	const stale = (detail: string): Error =>
		new Error(
			`stale event SHA does not match merge commit: event ${eventSha} vs live ${mergeOid} (${detail})`,
		);
	if (event === null || event === undefined || live === undefined) {
		throw stale('merge commit tree and parents are unavailable to compare');
	}
	if (event.parents.length !== 2 || live.parents.length !== 2) {
		throw stale('expected a two-parent merge commit on both sides');
	}
	if (event.parents[1] !== headRefOid || live.parents[1] !== headRefOid) {
		throw stale('the PR head moved since the event merge commit was created');
	}
	if (event.parents[0] !== live.parents[0]) {
		throw stale(
			`the base branch moved: event base ${event.parents[0]}, live base ${live.parents[0]}`,
		);
	}
	if (event.tree !== live.tree) {
		throw stale(
			`the merge tree differs: event ${event.tree}, live ${live.tree}`,
		);
	}
};

export const assertLivePrRecordUnchanged = (
	before: LivePrRecord,
	after: LivePrRecord,
): void => {
	for (const field of [
		'headRefOid',
		'baseRefName',
		'mergeOid',
		'body',
		'isDraft',
	] as const) {
		if (
			field === 'mergeOid' &&
			before.mergeOid !== after.mergeOid &&
			isSameMergeContent(before, after)
		) {
			// GitHub re-minted the test merge commit with the same tree and parents.
			continue;
		}
		if (before[field] !== after[field]) {
			throw new Error(
				`live PR ${field} changed between policy read and snapshot`,
			);
		}
	}
};

export const validatePrSnapshotBinding = ({
	pr,
	run,
	eventSha,
	eventMergeCommit,
	eventName,
	runId,
	runAttempt,
}: LivePrSnapshotBinding): void => {
	const mergeOid = pr.potentialMergeCommit?.oid;
	if (!mergeOid) {
		throw new Error('live PR has no potential merge commit');
	}
	if (pr.headRefOid !== run.head_sha) {
		throw new Error('live PR head does not match workflow run head');
	}
	if (eventSha !== mergeOid) {
		assertEventMergeMatchesLive(
			eventSha,
			mergeOid,
			eventMergeCommit,
			liveMergeCommitContent(pr.potentialMergeCommit),
			pr.headRefOid,
		);
	}
	if (eventName !== undefined && eventName !== run.event) {
		throw new Error('workflow event does not match the current event');
	}
	if (run.path !== '.github/workflows/ci.yml') {
		throw new Error('workflow path does not match the central workflow');
	}
	if (run.event !== 'pull_request') {
		throw new Error('workflow action is not pull_request');
	}
	if (run.id !== runId || run.run_attempt !== runAttempt) {
		throw new Error('workflow run identity does not match the current attempt');
	}
};

export type PrSnapshot = {
	schema_version: 1;
	pr_number: number;
	head_sha: string;
	base_ref_name: string;
	potential_merge_commit_oid: string;
	body_sha256: string;
	is_draft: boolean;
	event_name: string;
	event_sha: string;
	workflow_path: string;
	workflow_id: number;
	workflow_action: string;
	run_id: number;
	run_attempt: number;
	event_merge_tree?: string;
	event_merge_parents?: string[];
	potential_merge_tree?: string;
	potential_merge_parents?: string[];
};

export const createPrSnapshot = (input: PrSnapshotInput): PrSnapshot => {
	const snapshot: PrSnapshot = {
		schema_version: 1,
		pr_number: input.pr_number,
		head_sha: input.head_sha,
		base_ref_name: input.base_ref_name,
		potential_merge_commit_oid: input.potential_merge_commit_oid,
		body_sha256: createHash('sha256').update(input.body).digest('hex'),
		is_draft: input.is_draft,
		event_name: input.event_name,
		event_sha: input.event_sha,
		workflow_path: input.workflow_path,
		workflow_id: input.workflow_id,
		workflow_action: input.workflow_action,
		run_id: input.run_id,
		run_attempt: input.run_attempt,
	};
	// Additive content fields are present only when the gate could read them.
	if (input.event_merge_tree !== undefined) {
		snapshot.event_merge_tree = input.event_merge_tree;
	}
	if (input.event_merge_parents !== undefined) {
		snapshot.event_merge_parents = input.event_merge_parents;
	}
	if (input.potential_merge_tree !== undefined) {
		snapshot.potential_merge_tree = input.potential_merge_tree;
	}
	if (input.potential_merge_parents !== undefined) {
		snapshot.potential_merge_parents = input.potential_merge_parents;
	}
	return snapshot;
};

const ghJson = <T>(args: string[]): T =>
	sharedGhJson<T>(args, undefined, execFileGh, `gh ${args.join(' ')}`);

const LIVE_PR_MERGE_QUERY = `query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){headRefOid potentialMergeCommit{oid tree{oid} parents(first:3){nodes{oid}}}}}}`;

/**
 * GitHub computes the potential merge commit asynchronously after the base
 * branch moves, so a missing value right after a merge is pending, not wrong.
 * The bound is one place: six reads with a fixed delay between them.
 */
export const LIVE_MERGE_COMPUTATION_ATTEMPTS = 6;
export const LIVE_MERGE_COMPUTATION_DELAY_MS = 5000;

export type LiveMergeState = {
	headRefOid?: string;
	potentialMergeCommit?: LivePotentialMergeCommit | null;
};

export type LiveMergeReads = {
	read: () => LiveMergeState;
	sleep: (milliseconds: number) => Promise<void>;
	log: (message: string) => void;
};

/**
 * Re-reads the live PR until GitHub has computed its potential merge commit,
 * logging every wait, and fails after the fixed bound with a rerun message.
 * The reader, sleep and log are injected so tests run instantly.
 */
export const readLiveMergeStateWhenComputed = async ({
	read,
	sleep,
	log,
}: LiveMergeReads): Promise<{ state: LiveMergeState; mergeOid: string }> => {
	for (
		let attempt = 1;
		attempt <= LIVE_MERGE_COMPUTATION_ATTEMPTS;
		attempt += 1
	) {
		const state = read();
		const mergeOid = state.potentialMergeCommit?.oid;
		if (mergeOid) {
			return { state, mergeOid };
		}
		if (attempt < LIVE_MERGE_COMPUTATION_ATTEMPTS) {
			log(
				`live PR has no potential merge commit yet (read ${attempt}/${LIVE_MERGE_COMPUTATION_ATTEMPTS}); waiting ${LIVE_MERGE_COMPUTATION_DELAY_MS / 1000}s before re-reading`,
			);
			await sleep(LIVE_MERGE_COMPUTATION_DELAY_MS);
		}
	}
	const waitedSeconds =
		((LIVE_MERGE_COMPUTATION_ATTEMPTS - 1) * LIVE_MERGE_COMPUTATION_DELAY_MS) /
		1000;
	throw new Error(
		`GitHub has not computed the potential merge commit for this PR yet after ${LIVE_MERGE_COMPUTATION_ATTEMPTS} reads over ${waitedSeconds}s; rerun this job once GitHub has computed it`,
	);
};

// One GraphQL read so the head, oid, tree and parents describe the same state.
const readLivePrMergeState = (
	repo: string,
	prNumber: string,
): LiveMergeState => {
	const [owner = '', name = ''] = repo.split('/');
	const response = ghJson<{
		data?: {
			repository?: {
				pullRequest?: {
					headRefOid?: string;
					potentialMergeCommit?: LivePotentialMergeCommit | null;
				} | null;
			} | null;
		};
	}>([
		'api',
		'graphql',
		'-f',
		`query=${LIVE_PR_MERGE_QUERY}`,
		'-F',
		`owner=${owner}`,
		'-F',
		`name=${name}`,
		'-F',
		`number=${prNumber}`,
	]);
	return response.data?.repository?.pullRequest ?? {};
};

const git = (args: string[]): string =>
	execFileSync('git', args, {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
	});

export type EventMergeCommitReaders = {
	git: (args: string[]) => string;
	ghJson: <T>(args: string[]) => T;
};

export type LivePrRecordReaders = EventMergeCommitReaders & {
	readMergeState: (repo: string, prNumber: string) => LiveMergeState;
	sleep: (milliseconds: number) => Promise<void>;
	log: (message: string) => void;
};

const defaultLivePrRecordReaders = (): LivePrRecordReaders => ({
	git,
	ghJson,
	readMergeState: readLivePrMergeState,
	sleep: delay,
	log: (message) => console.log(message),
});

/**
 * Parses the header of a raw commit object into its tree and parents.
 * Continuation lines (leading space, e.g. a gpgsig block) are skipped and the
 * message after the first blank line is ignored.
 */
export const parseCommitObject = (raw: string): MergeCommitContent | null => {
	let tree: string | undefined;
	const parents: string[] = [];
	for (const line of raw.split('\n')) {
		if (line === '') {
			break;
		}
		if (line.startsWith('tree ') && tree === undefined) {
			tree = line.slice('tree '.length).trim();
		} else if (line.startsWith('parent ')) {
			parents.push(line.slice('parent '.length).trim());
		}
	}
	return tree ? { tree, parents } : null;
};

// The gate job checks out the event merge commit with `fetch-depth: 0`, so the
// object is local even after GitHub has re-minted the live merge commit. The
// raw object is read with --no-replace-objects so replace refs and grafts
// cannot rewrite its parents. A missing object (shallow checkout) or anything
// but a two-parent commit falls back to the REST commits API.
export const readEventMergeCommit = (
	repo: string,
	eventSha: string,
	readers: EventMergeCommitReaders = { git, ghJson },
): MergeCommitContent | null => {
	try {
		const local = parseCommitObject(
			readers.git(['--no-replace-objects', 'cat-file', 'commit', eventSha]),
		);
		if (local !== null && local.parents.length === 2) {
			return local;
		}
	} catch {
		// fall through to the REST API
	}
	try {
		const commit = readers.ghJson<{
			commit?: { tree?: { sha?: string } };
			parents?: Array<{ sha?: string }>;
		}>(['api', `repos/${repo}/commits/${eventSha}`]);
		const tree = commit.commit?.tree?.sha;
		if (tree) {
			return {
				tree,
				parents: (commit.parents ?? []).map((parent) => parent.sha ?? ''),
			};
		}
	} catch {
		// unavailable: the binding check reports it as stale
	}
	return null;
};

type LivePrApiResponse = LivePrSnapshotBinding['pr'] & {
	author?: { login?: string | null } | null;
};

type LivePrRecordEnvelope = {
	schema_version: 1;
	pr_number: number;
	pr: LivePrRecord & { author_login: string };
	run: LivePrSnapshotBinding['run'];
	event_sha: string;
	event_name: string;
	event_merge_commit?: MergeCommitContent;
};

export const readLivePrRecord = async (
	repo: string,
	prNumber: string,
	runId: number,
	runAttempt: number,
	eventSha: string,
	eventName: string,
	readers: LivePrRecordReaders = defaultLivePrRecordReaders(),
): Promise<LivePrRecordEnvelope> => {
	const pr = readers.ghJson<LivePrApiResponse>([
		'pr',
		'view',
		prNumber,
		'--repo',
		repo,
		'--json',
		'baseRefName,body,isDraft,author',
	]);
	const { state: mergeState, mergeOid } = await readLiveMergeStateWhenComputed({
		read: () => readers.readMergeState(repo, prNumber),
		sleep: readers.sleep,
		log: readers.log,
	});
	pr.headRefOid = mergeState.headRefOid ?? '';
	pr.potentialMergeCommit = mergeState.potentialMergeCommit;
	const run = readers.ghJson<LivePrSnapshotBinding['run']>([
		'api',
		`repos/${repo}/actions/runs/${runId}`,
	]);
	const liveContent = liveMergeCommitContent(pr.potentialMergeCommit);
	const eventMergeCommit =
		eventSha === mergeOid
			? liveContent
			: readEventMergeCommit(repo, eventSha, readers);
	validatePrSnapshotBinding({
		pr,
		run,
		eventSha,
		eventMergeCommit,
		eventName,
		runId,
		runAttempt,
	});
	const envelope: LivePrRecordEnvelope = {
		schema_version: 1,
		pr_number: Number(prNumber),
		pr: {
			headRefOid: pr.headRefOid,
			baseRefName: pr.baseRefName,
			mergeOid,
			mergeTree: liveContent?.tree,
			mergeParents: liveContent?.parents,
			body: pr.body ?? '',
			isDraft: pr.isDraft,
			author_login: pr.author?.login ?? '',
		},
		run,
		event_sha: eventSha,
		event_name: eventName,
	};
	if (eventMergeCommit !== undefined && eventMergeCommit !== null) {
		envelope.event_merge_commit = eventMergeCommit;
	}
	return envelope;
};

export const assertRunUnchanged = (
	before: LivePrSnapshotBinding['run'],
	after: LivePrSnapshotBinding['run'],
): void => {
	for (const field of [
		'head_sha',
		'path',
		'workflow_id',
		'event',
		'id',
		'run_attempt',
	] as const) {
		if (before[field] !== after[field]) {
			throw new Error(
				`workflow run ${field} changed between policy read and snapshot`,
			);
		}
	}
};

if (isDirectRun(import.meta.url)) {
	const repo = process.env.GH_REPO ?? process.env.GITHUB_REPOSITORY;
	const prNumber =
		process.env.PR_NUMBER ?? process.env.GITHUB_EVENT_PULL_REQUEST_NUMBER;
	const eventSha = process.env.GITHUB_SHA;
	const runId = Number(process.env.GITHUB_RUN_ID ?? 0);
	const runAttempt = Number(process.env.GITHUB_RUN_ATTEMPT ?? 1);
	if (!repo || !prNumber || !eventSha) {
		throw new Error(
			'GH_REPO, PR_NUMBER, and GITHUB_SHA are required for a PR snapshot',
		);
	}
	const eventName = process.env.GITHUB_EVENT_NAME ?? 'pull_request';
	const outputDirectory = process.env.CI_RESULT_DIR ?? 'ci-results';
	const liveRecordPath =
		process.env.CI_LIVE_PR_RECORD_PATH ??
		path.join(outputDirectory, 'ci-live-pr.json');
	const phase = process.env.CI_PR_PHASE ?? 'snapshot';
	const canonical =
		phase === 'snapshot'
			? (JSON.parse(
					await readFile(liveRecordPath, 'utf8'),
				) as LivePrRecordEnvelope)
			: undefined;
	const live = await readLivePrRecord(
		repo,
		prNumber,
		runId,
		runAttempt,
		eventSha,
		eventName,
	);
	if (canonical !== undefined) {
		assertLivePrRecordUnchanged(canonical.pr, live.pr);
		assertRunUnchanged(canonical.run, live.run);
		if (canonical.event_sha !== live.event_sha) {
			throw new Error('event SHA changed between policy read and snapshot');
		}
		if (canonical.event_name !== live.event_name) {
			throw new Error('event name changed between policy read and snapshot');
		}
	} else {
		await mkdir(path.dirname(liveRecordPath), { recursive: true });
		await writeFile(liveRecordPath, `${JSON.stringify(live, null, 2)}\n`);
		process.exit(0);
	}
	const mergeOid = live.pr.mergeOid;
	const snapshot = createPrSnapshot({
		pr_number: live.pr_number,
		head_sha: live.pr.headRefOid,
		base_ref_name: live.pr.baseRefName,
		potential_merge_commit_oid: mergeOid,
		body: live.pr.body,
		is_draft: live.pr.isDraft,
		event_name: eventName,
		event_sha: eventSha,
		workflow_path: live.run.path,
		workflow_id: live.run.workflow_id,
		workflow_action: live.run.event,
		run_id: live.run.id,
		run_attempt: live.run.run_attempt,
		event_merge_tree: live.event_merge_commit?.tree,
		event_merge_parents: live.event_merge_commit?.parents,
		potential_merge_tree: live.pr.mergeTree,
		potential_merge_parents: live.pr.mergeParents,
	});
	const output = path.join(outputDirectory, 'ci-pr-snapshot.json');
	await mkdir(path.dirname(output), { recursive: true });
	await writeFile(output, `${JSON.stringify(snapshot, null, 2)}\n`);
}
