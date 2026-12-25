import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';

import { execFileGh, ghJson, ghText, type GhApiResult } from './ci-gh-api.ts';
import {
	QUALITY_CLI,
	classifyPath,
	loadConfig,
	type QualityConfig,
} from './conventions-quality.ts';
import { isDirectRun } from './is-direct-run.ts';
import { repoRoot } from './repo-root.ts';

export const REPORT_TITLE = 'Weekly: promised work that stopped';
export const STALE_DAYS = 7;
const OWNER = 'radandevist';
const REPORT_AUTHOR = /^(app\/)?github-actions$/;
const LIST_LIMIT = 1000;

// Targets for the end of December 2026 (best effort); zones not listed have none.
type Target = { complexityPer1k?: number; duplicationPer1k?: number };
const TARGETS = new Map<string, Target>([
	['api', { complexityPer1k: 60 }],
	['front', { complexityPer1k: 55 }],
	['tests-api', { duplicationPer1k: 150 }],
	['tests-front', { duplicationPer1k: 120 }],
]);

export type Item = {
	number: number;
	title: string;
	url: string;
	createdAt: string;
};
export type MergedPr = {
	number: number;
	url: string;
	mergedAt: string;
	body: string;
	closes: number[];
};
export type Figures = Record<
	string,
	{ complexityPer1k: number; duplicationPer1k: number; overCap: number }
>;
type Stored = {
	date: string;
	figures: Figures;
	previous: Figures | null;
	stopped: number[];
};

/** Everything the report needs from the outside world; tests pass a fake. */
export interface WeeklyPort {
	openIssues(label: string): Item[];
	closedIssues(label: string, sinceDay: string): Item[];
	openPullRequests(label: string): Item[];
	mergedPullRequests(): MergedPr[];
	quality(): Figures;
	findReport(title: string): { number: number; body: string } | null;
	createReport(title: string, body: string): number;
	pin(number: number): void;
	updateReport(number: number, body: string): void;
	comment(number: number, body: string): void;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MARKER = /<!-- quality: (.*?) -->/;
const day = (iso: string): string => iso.slice(0, 10);

// Titles are written by other people: no mention (also through an entity), no HTML, no markdown link.
const esc = (text: string): string =>
	text.replace(/@/g, '@\u200b').replace(/[&\\<>[\]]/g, (char) => `\\${char}`);
const link = (item: { number: number; url: string }): string =>
	`[#${String(item.number)}](${item.url})`;
const line = (item: Item): string => `- ${link(item)} ${esc(item.title)}`;

// Progress is a closing reference, or a keyword line naming this repository's number.
const mentions = (pr: MergedPr, issue: number): boolean =>
	pr.closes.includes(issue) ||
	new RegExp(
		`^\\s*(?:[-*]\\s*)?(?:Part of|Refs?|Closes|Fixes)\\s+\\[?#${String(issue)}(?!\\d)`,
		'im',
	).test(pr.body);

type Stalled = { issue: Item; last: MergedPr | null; since: string };

export const findStalled = (
	issues: Item[],
	merged: MergedPr[],
	now: Date,
): Stalled[] => {
	const limit = now.getTime() - STALE_DAYS * DAY_MS;
	return issues
		.map((issue): Stalled => {
			const last =
				merged
					.filter((pr) => mentions(pr, issue.number))
					.sort((a, b) => b.mergedAt.localeCompare(a.mergedAt))[0] ?? null;
			return { issue, last, since: last?.mergedAt ?? issue.createdAt };
		})
		.filter((entry) => new Date(entry.since).getTime() <= limit)
		.sort((a, b) => a.since.localeCompare(b.since));
};

const round = (value: number): string => value.toFixed(1);
const signed = (value: number): string =>
	`${value >= 0 ? '+' : ''}${round(value)}`;
const change = (now: number, before: number | undefined): string =>
	before === undefined ? 'new' : signed(now - before);
const gap = (now: number, target: number | undefined): string =>
	target === undefined
		? ''
		: `, ${signed(now - target)} from target ${String(target)}`;

const qualityLines = (figures: Figures, before: Figures | null): string[] =>
	Object.entries(figures).map(([zone, now]) => {
		const old = before?.[zone];
		const target = TARGETS.get(zone);
		const cap = change(now.overCap, old?.overCap).replace(/\.0$/, '');
		return (
			`- ${zone}: complexity ${round(now.complexityPer1k)} (${change(now.complexityPer1k, old?.complexityPer1k)}${gap(now.complexityPer1k, target?.complexityPer1k)}), ` +
			`duplication ${round(now.duplicationPer1k)} (${change(now.duplicationPer1k, old?.duplicationPer1k)}${gap(now.duplicationPer1k, target?.duplicationPer1k)}), ` +
			`functions above the cap ${String(now.overCap)} (${cap})`
		);
	});

export const parseStored = (body: string | undefined): Stored | null => {
	const raw = body === undefined ? undefined : MARKER.exec(body)?.[1];
	if (raw === undefined) {
		return null;
	}
	try {
		return JSON.parse(raw) as Stored;
	} catch {
		return null;
	}
};

// A second run on the same day keeps comparing with the week before.
const previousFigures = (
	stored: Stored | null,
	today: string,
): Figures | null =>
	stored?.date === today ? stored.previous : (stored?.figures ?? null);

type Quality = { figures: Figures } | { error: string };

export const buildBody = (input: {
	now: Date;
	checked: number;
	mergedChecked: number;
	stalled: Stalled[];
	closed: Item[];
	paused: Item[];
	quality: Quality;
	stored: Stored | null;
}) => {
	const today = day(input.now.toISOString());
	const { stored, quality } = input;
	const before = previousFigures(stored, today);
	const lines =
		'figures' in quality
			? qualityLines(quality.figures, before)
			: [`Not measured: ${esc(quality.error)}. Last known figures are kept.`];
	const measured = 'figures' in quality;
	const keep = {
		date: measured ? today : (stored?.date ?? today),
		figures: measured ? quality.figures : (stored?.figures ?? {}),
		previous: measured ? before : (stored?.previous ?? null),
		stopped: input.stalled.map((entry) => entry.issue.number),
	} satisfies Stored;
	const body = [
		`Updated ${today}. Replaced every week; each run also adds a comment.`,
		'',
		`## Promised, no merged pull request for ${String(STALE_DAYS)} days or more`,
		`Checked ${String(input.checked)} open promised issues against the last ${String(input.mergedChecked)} merged pull requests. Oldest first.`,
		...(input.stalled.length === 0
			? ['Nothing stopped.']
			: input.stalled.map(({ issue, last, since }) =>
					last === null
						? `- ${link(issue)} ${esc(issue.title)}: no merged pull request among the last ${String(input.mergedChecked)}, opened ${day(since)}`
						: `- ${link(issue)} ${esc(issue.title)}: last merged ${link(last)} on ${day(since)}`,
				)),
		'',
		'## Promised, closed in the last 7 days',
		...(input.closed.length === 0 ? ['None.'] : input.closed.map(line)),
		'',
		'## Paused',
		...(input.paused.length > 0 ? input.paused.map(line) : ['None.']),
		'',
		'## Quality, per 1,000 lines (change from last week, then from the target)',
		...lines,
		'',
		`<!-- quality: ${JSON.stringify(keep)} -->`,
	].join('\n');
	return { body, qualityLines: lines };
};

// The tool prints minified code around its error: keep the error line only.
const firstError = (text: string): string =>
	(/^.*Error:.*$/m.exec(text)?.[0] ?? text).slice(0, 300);

const measure = (port: WeeklyPort): Quality => {
	try {
		return { figures: port.quality() };
	} catch (error) {
		return {
			error: firstError(error instanceof Error ? error.message : String(error)),
		};
	}
};

// The comment goes first: a failed run must not hide the stops from the rerun.
const publish = (
	port: WeeklyPort,
	existing: number | undefined,
	body: string,
	comment: string,
): string[] => {
	const errors: string[] = [];
	const number =
		existing ??
		port.createReport(REPORT_TITLE, 'First run, the report follows.');
	if (existing === undefined) {
		try {
			port.pin(number);
		} catch (error) {
			errors.push(
				`pin failed: ${firstError(error instanceof Error ? error.message : String(error))}`,
			);
		}
	}
	port.comment(number, comment);
	port.updateReport(number, body);
	return errors;
};

export const runReport = (
	port: WeeklyPort,
	options: { dryRun: boolean; now?: Date },
) => {
	const now = options.now ?? new Date();
	const promised = port.openIssues('promised');
	if (promised.length === 0) {
		throw new Error(
			'no open issue carries the promised label: is the label renamed?',
		);
	}
	const existing = port.findReport(REPORT_TITLE);
	const stored = parseStored(existing?.body);
	const merged = port.mergedPullRequests();
	const stalled = findStalled(promised, merged, now);
	const quality = measure(port);
	const built = buildBody({
		now,
		checked: promised.length,
		mergedChecked: merged.length,
		stalled,
		closed: port.closedIssues(
			'promised',
			day(new Date(now.getTime() - STALE_DAYS * DAY_MS).toISOString()),
		),
		paused: [...port.openIssues('paused'), ...port.openPullRequests('paused')],
		quality,
		stored,
	});
	const fresh = stalled
		.map((entry) => entry.issue)
		.filter((issue) => !(stored?.stopped ?? []).includes(issue.number));
	const comment = [
		`@${OWNER} weekly check ${day(now.toISOString())}: ${String(stalled.length)} of ${String(promised.length)} promised issues stopped, ${
			fresh.length === 0
				? 'none new'
				: `new: ${fresh.map((issue) => `#${String(issue.number)}`).join(', ')}`
		}.`,
		'',
		...built.qualityLines,
	].join('\n');
	const errors: string[] = [];
	if ('error' in quality) {
		errors.push(`quality not measured: ${quality.error}`);
	}
	if (!options.dryRun) {
		errors.push(...publish(port, existing?.number, built.body, comment));
	}
	return { body: built.body, comment, errors };
};

const argv = (fixed: string, ...values: string[]): string[] => [
	...fixed.split(' '),
	...values,
];

type GhRun = (args: string[]) => GhApiResult;

const MERGED_QUERY = `query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: MERGED, first: 100, after: $after, orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes { number url mergedAt body closingIssuesReferences(first: 20) { nodes { number repository { nameWithOwner } } } }
    }
  }
}`;

type MergedNode = Omit<MergedPr, 'closes'> & {
	closingIssuesReferences: {
		nodes: { number: number; repository: { nameWithOwner: string } }[];
	};
};
type MergedPage = {
	data: {
		repository: {
			pullRequests: {
				pageInfo: { hasNextPage: boolean; endCursor: string | null };
				nodes: MergedNode[];
			};
		};
	};
};

const mergedPullRequests = (gh: GhRun, repo: string): MergedPr[] => {
	const [owner = '', name = ''] = repo.split('/');
	const merged: MergedPr[] = [];
	let after: string | null = null;
	for (let page = 0; page < 5; page += 1) {
		const args = argv(
			`api graphql -F owner=${owner} -F name=${name} -f`,
			`query=${MERGED_QUERY}`,
			...(after === null ? [] : ['-F', `after=${after}`]),
		);
		const result: MergedPage = ghJson<MergedPage>(args, undefined, gh, 'gh');
		const { nodes, pageInfo } = result.data.repository.pullRequests;
		merged.push(
			...nodes.map((pr) => ({
				number: pr.number,
				url: pr.url,
				mergedAt: pr.mergedAt,
				body: pr.body,
				closes: pr.closingIssuesReferences.nodes
					.filter(
						(ref) =>
							ref.repository.nameWithOwner.toLowerCase() === repo.toLowerCase(),
					)
					.map((ref) => ref.number),
			})),
		);
		if (!pageInfo.hasNextPage) {
			break;
		}
		after = pageInfo.endCursor;
	}
	return merged;
};

export const ghPort = (
	repo: string,
	gh: GhRun,
	measure: () => Figures,
): WeeklyPort => {
	const json = <T>(args: string[]): T =>
		ghJson<T>([...args, '-R', repo], undefined, gh, 'gh');
	const text = (args: string[]): string =>
		ghText([...args, '-R', repo], undefined, gh, 'gh');
	const list = (
		kind: 'issue' | 'pr',
		label: string,
		...extra: string[]
	): Item[] => {
		const items = json<Item[]>(
			argv(
				`${kind} list --limit ${String(LIST_LIMIT)} --json number,title,url,createdAt`,
				'--label',
				label,
				...extra,
			),
		);
		if (items.length >= LIST_LIMIT) {
			throw new Error(
				`more than ${String(LIST_LIMIT)} ${label} items: the list is cut`,
			);
		}
		return items;
	};
	type Found = {
		number: number;
		title: string;
		body: string;
		author: { login: string };
	};
	return {
		openIssues: (label) => list('issue', label, '--state', 'open'),
		closedIssues: (label, sinceDay) =>
			list(
				'issue',
				label,
				'--state',
				'closed',
				'--search',
				`closed:>=${sinceDay}`,
			),
		openPullRequests: (label) => list('pr', label, '--state', 'open'),
		mergedPullRequests: () => mergedPullRequests(gh, repo),
		quality: measure,
		findReport: (title) =>
			json<Found[]>(
				argv(
					'issue list --state open --limit 100 --json number,title,body,author',
					'--search',
					`"${title}" in:title`,
				),
			).find(
				(issue) =>
					issue.title === title && REPORT_AUTHOR.test(issue.author.login),
			) ?? null,
		createReport: (title, body) => {
			const url = text(
				argv('issue create', '--title', title, '--body', body),
			).trim();
			return Number(url.slice(url.lastIndexOf('/') + 1));
		},
		pin: (number) => {
			text(['issue', 'pin', String(number)]);
		},
		updateReport: (number, body) => {
			text(['issue', 'edit', String(number), '--body', body]);
		},
		comment: (number, body) => {
			text(['issue', 'comment', String(number), '--body', body]);
		},
	};
};

// The gate's own measure, in process, so no child sees the GitHub token.
const QUALITY_MODULES = path.join(path.dirname(QUALITY_CLI), 'quality');
const load = <T>(file: string): T =>
	createRequire(import.meta.url)(path.join(QUALITY_MODULES, file)) as T;

type Snapshot = {
	files: { path: string; blob: string }[];
	blobs: Record<string, { functions: { cognitive: number }[] }>;
};
type ZoneMetrics = Record<string, Record<string, number>>;
type Per1k = Record<string, Omit<Figures[string], 'overCap'>>;

export const measureQuality = (): Figures => {
	const { readSnapshot } = load<{ readSnapshot: (root: string) => Snapshot }>(
		'coderot.js',
	);
	const { assertSnapshot, measureZones, toBaselineZones } = load<{
		assertSnapshot: (snapshot: Snapshot, config: QualityConfig) => void;
		measureZones: (snapshot: Snapshot, config: QualityConfig) => ZoneMetrics;
		toBaselineZones: (metrics: ZoneMetrics, config: QualityConfig) => Per1k;
	}>('snapshot.js');
	const root = repoRoot();
	const config = loadConfig(root, 'quality.config.json');
	const token = process.env.GH_TOKEN;
	delete process.env.GH_TOKEN;
	try {
		const snapshot = readSnapshot(root);
		assertSnapshot(snapshot, config);
		const zones = toBaselineZones(measureZones(snapshot, config), config);
		return Object.fromEntries(
			Object.entries(zones).map(([zone, figures]) => [
				zone,
				{
					...figures,
					overCap: snapshot.files
						.filter((file) => classifyPath(file.path, config)?.name === zone)
						.flatMap((file) => snapshot.blobs[file.blob]?.functions ?? [])
						.filter((fn) => fn.cognitive > config.functionCap).length,
				},
			]),
		);
	} finally {
		if (token !== undefined) {
			process.env.GH_TOKEN = token;
		}
	}
};

export const cli = (
	port: WeeklyPort,
	args: string[],
	write: (text: string) => void,
): number => {
	const dryRun = args.includes('--dry-run');
	const outcome = runReport(port, { dryRun });
	if (dryRun) {
		write(`${outcome.body}\n\n--- comment ---\n${outcome.comment}\n`);
	}
	// The list is already written; a red run says something is missing.
	for (const error of outcome.errors) {
		write(`${error}\n`);
	}
	return outcome.errors.length === 0 ? 0 : 1;
};

if (isDirectRun(import.meta.url)) {
	const repo = process.env.GITHUB_REPOSITORY ?? 'PublyApp/publyapp';
	const port = ghPort(repo, (args) => execFileGh(args), measureQuality);
	process.exitCode = cli(port, process.argv.slice(2), (text) => {
		process.stdout.write(text);
	});
}
