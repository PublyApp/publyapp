import { spawnSync } from 'node:child_process';
import process from 'node:process';

import { execFileGh, type GhApiResult } from './ci-gh-api.ts';
import { isDirectRun } from './is-direct-run.ts';
import { repoRoot } from './repo-root.ts';

export const REPORT_TITLE = 'Weekly: promised work that stopped';
export const STALE_DAYS = 7;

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
	{ complexityPer1k: number; duplicationPer1k: number }
>;
type Stored = { date: string; figures: Figures; previous: Figures | null };

/** Everything the report needs from the outside world; tests pass a fake. */
export interface WeeklyPort {
	openIssues(label: string): Item[];
	openPullRequests(label: string): Item[];
	mergedPullRequests(): MergedPr[];
	quality(): Figures;
	findReport(title: string): { number: number; body: string } | null;
	createReport(title: string, body: string): void;
	updateReport(number: number, body: string): void;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MARKER = /<!-- quality: (.*?) -->/;
const day = (iso: string): string => iso.slice(0, 10);
const link = (item: { number: number; url: string }): string =>
	`[#${String(item.number)}](${item.url})`;

const mentions = (pr: MergedPr, issue: number): boolean =>
	pr.closes.includes(issue) ||
	new RegExp(`#${String(issue)}(?!\\d)`).test(pr.body);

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
const delta = (now: number, before: number | undefined): string =>
	before === undefined
		? 'new'
		: `${now - before >= 0 ? '+' : ''}${round(now - before)}`;

const qualityLines = (figures: Figures, before: Figures | null): string[] =>
	Object.entries(figures).map(([zone, now]) => {
		const old = before?.[zone];
		return `- ${zone}: complexity ${round(now.complexityPer1k)} (${delta(now.complexityPer1k, old?.complexityPer1k)}), duplication ${round(now.duplicationPer1k)} (${delta(now.duplicationPer1k, old?.duplicationPer1k)})`;
	});

const list = (items: Item[], empty: string): string[] =>
	items.length === 0
		? [empty]
		: items.map((item) => `- ${link(item)} ${item.title}`);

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
): Figures | null => {
	if (stored === null) {
		return null;
	}
	return stored.date === today ? stored.previous : stored.figures;
};

export const buildBody = (input: {
	now: Date;
	stalled: Stalled[];
	paused: Item[];
	figures: Figures;
	stored: Stored | null;
}): string => {
	const today = day(input.now.toISOString());
	const { stored } = input;
	const before = previousFigures(stored, today);
	const keep = {
		date: today,
		figures: input.figures,
		previous: before,
	} satisfies Stored;
	return [
		`Updated ${today}. Replaced every week.`,
		'',
		`## Promised, no merged pull request for ${String(STALE_DAYS)} days or more`,
		'Oldest first.',
		...(input.stalled.length === 0
			? ['Nothing stopped.']
			: input.stalled.map(({ issue, last, since }) =>
					last === null
						? `- ${link(issue)} ${issue.title}: no merged pull request since it was opened on ${day(since)}`
						: `- ${link(issue)} ${issue.title}: last merged ${link(last)} on ${day(since)}`,
				)),
		'',
		'## Paused',
		...list(input.paused, 'Nothing is paused.'),
		'',
		'## Quality, per 1,000 lines (change from last week)',
		...qualityLines(input.figures, before),
		'',
		`<!-- quality: ${JSON.stringify(keep)} -->`,
	].join('\n');
};

export const runReport = (
	port: WeeklyPort,
	options: { dryRun: boolean; now?: Date },
): string => {
	const now = options.now ?? new Date();
	const existing = port.findReport(REPORT_TITLE);
	const body = buildBody({
		now,
		stalled: findStalled(
			port.openIssues('promised'),
			port.mergedPullRequests(),
			now,
		),
		paused: [...port.openIssues('paused'), ...port.openPullRequests('paused')],
		figures: port.quality(),
		stored: parseStored(existing?.body),
	});
	if (!options.dryRun) {
		if (existing === null) {
			port.createReport(REPORT_TITLE, body);
		} else {
			port.updateReport(existing.number, body);
		}
	}
	return body;
};

type GhRun = (args: string[]) => GhApiResult;

const must = (result: GhApiResult): string => {
	if (result.status !== 0) {
		throw new Error(
			`gh failed (${String(result.status)}): ${result.stderr.trim()}`,
		);
	}
	return result.stdout;
};

const MERGED_QUERY = `query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: MERGED, first: 100, after: $after, orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes { number url mergedAt body closingIssuesReferences(first: 20) { nodes { number } } }
    }
  }
}`;
const MERGED_PAGES = 5;

type MergedPage = {
	data: {
		repository: {
			pullRequests: {
				pageInfo: { hasNextPage: boolean; endCursor: string | null };
				nodes: {
					number: number;
					url: string;
					mergedAt: string;
					body: string;
					closingIssuesReferences: { nodes: { number: number }[] };
				}[];
			};
		};
	};
};

// ponytail: the 500 most recently updated merged pull requests; raise MERGED_PAGES if a week ever holds more.
const mergedPullRequests = (gh: GhRun, repo: string): MergedPr[] => {
	const [owner = '', name = ''] = repo.split('/');
	const merged: MergedPr[] = [];
	let after: string | null = null;
	for (let page = 0; page < MERGED_PAGES; page += 1) {
		const args = [
			'api',
			'graphql',
			'-f',
			`query=${MERGED_QUERY}`,
			'-F',
			`owner=${owner}`,
			'-F',
			`name=${name}`,
		];
		const result: MergedPage = JSON.parse(
			must(gh(after === null ? args : [...args, '-F', `after=${after}`])),
		) as MergedPage;
		const { nodes, pageInfo } = result.data.repository.pullRequests;
		merged.push(
			...nodes.map((pr) => ({
				number: pr.number,
				url: pr.url,
				mergedAt: pr.mergedAt,
				body: pr.body,
				closes: pr.closingIssuesReferences.nodes.map((ref) => ref.number),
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
		JSON.parse(must(gh([...args, '-R', repo]))) as T;
	const listOpen = (kind: 'issue' | 'pr', label: string): Item[] =>
		json<{ number: number; title: string; url: string; createdAt: string }[]>([
			kind,
			'list',
			'--label',
			label,
			'--state',
			'open',
			'--limit',
			'200',
			'--json',
			'number,title,url,createdAt',
		]);
	return {
		openIssues: (label) => listOpen('issue', label),
		openPullRequests: (label) => listOpen('pr', label),
		mergedPullRequests: () => mergedPullRequests(gh, repo),
		quality: measure,
		findReport: (title) =>
			json<{ number: number; title: string; body: string }[]>([
				'issue',
				'list',
				'--state',
				'open',
				'--search',
				`"${title}" in:title`,
				'--json',
				'number,title,body',
			]).find((issue) => issue.title === title) ?? null,
		createReport: (title, body) => {
			must(
				gh(['issue', 'create', '-R', repo, '--title', title, '--body', body]),
			);
		},
		updateReport: (number, body) => {
			must(gh(['issue', 'edit', String(number), '-R', repo, '--body', body]));
		},
	};
};

/** The gate prints its figures as the first JSON line, even when it then fails a check. */
export const measureQuality = (): Figures => {
	const result = spawnSync('pnpm', ['check:quality'], {
		cwd: repoRoot(),
		encoding: 'utf8',
		env: { ...process.env, QUALITY_BASE: 'HEAD' },
		maxBuffer: 16 * 1024 * 1024,
	});
	const line = result.stdout.split('\n').find((text) => text.startsWith('{'));
	if (line === undefined) {
		throw new Error(
			`check:quality printed no figures: ${result.stderr.trim()}`,
		);
	}
	return JSON.parse(line) as Figures;
};

if (isDirectRun(import.meta.url)) {
	const repo = process.env.GITHUB_REPOSITORY ?? 'PublyApp/publyapp';
	const port = ghPort(repo, (args) => execFileGh(args), measureQuality);
	const dryRun = process.argv.includes('--dry-run');
	const body = runReport(port, { dryRun });
	if (dryRun) {
		process.stdout.write(`${body}\n`);
	}
}
