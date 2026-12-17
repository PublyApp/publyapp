import type { JsonObject, JsonValue } from './json-value.ts';

/**
 * A fold packs several lane collectors (each with its own lane key, its own
 * `ci-lane-result` artifact and its own step-id namespace) into ONE workflow
 * job, so the setup steps run once. The gate machinery stays keyed by lane key:
 * this module is the only place that knows which physical job hosts a key.
 *
 * Pattern: Adapter. `expandFoldedJobs` presents a folded job to every existing
 * per-lane check as one virtual job per lane key (shared setup steps + the
 * lane's own steps), so no check had to learn about folding.
 *
 * Naming convention inside a folded job (the attribution rule):
 *  - a step owned by lane `K` has a name ending with ` [K]` and, when it has an
 *    id, an id starting with `K__` (so `checkout` of two lanes cannot collide);
 *  - every other step is shared setup and is seen by every lane of the job.
 */
export type CiJobFold = {
	/** Display name of the folded job, as the pull request shows it. */
	name: string;
	/** The display names of the separate jobs this one replaces. */
	replaces: readonly string[];
	/** The lane keys (artifact keys) the job hosts, in workflow order. */
	lanes: readonly string[];
};

export type CiJobFolds = Readonly<Record<string, CiJobFold>>;

/** No job is folded yet; ci.yml keeps one job per lane key. */
export const CI_JOB_FOLDS: CiJobFolds = {};

/** The workflow job that hosts a lane key (the key itself when not folded). */
export const hostJobIdOf = (
	key: string,
	folds: CiJobFolds = CI_JOB_FOLDS,
): string =>
	Object.entries(folds).find(([, fold]) => fold.lanes.includes(key))?.[0] ??
	key;

/** The distinct hosting jobs of `keys`, in first-appearance order. */
export const hostJobIdsOf = (
	keys: readonly string[],
	folds: CiJobFolds = CI_JOB_FOLDS,
): string[] => [...new Set(keys.map((key) => hostJobIdOf(key, folds)))];

/** `labels` with every folded job's replaced names collapsed into its own. */
export const foldedLabels = (
	labels: readonly string[],
	folds: CiJobFolds = CI_JOB_FOLDS,
): string[] => {
	const hostOf = new Map(
		Object.values(folds).flatMap((fold) =>
			fold.replaces.map((label) => [label, fold.name] as const),
		),
	);
	const mapped = labels.map((label) => hostOf.get(label) ?? label);
	const hostNames = new Set(hostOf.values());
	return mapped.filter(
		(label, index) => !hostNames.has(label) || mapped.indexOf(label) === index,
	);
};

type FoldStep = {
	[key: string]: JsonValue | undefined;
	id?: JsonValue;
	name?: JsonValue;
	env?: JsonObject;
};

const COLLECTOR_NAME = 'Collect ci-lane-result';
const tagOf = (key: string): string => ` [${key}]`;
const idPrefixOf = (key: string): string => `${key}__`;
const textOf = (value: JsonValue | undefined): string =>
	typeof value === 'string' ? value : '';

const nameOwner = (
	step: FoldStep,
	lanes: readonly string[],
): string | undefined =>
	lanes.find((lane) => textOf(step.name).endsWith(tagOf(lane)));

const idOwner = (
	step: FoldStep,
	lanes: readonly string[],
): string | undefined =>
	lanes.find((lane) => textOf(step.id).startsWith(idPrefixOf(lane)));

const attributionFindings = (
	host: string,
	step: FoldStep,
	lanes: readonly string[],
): string[] => {
	const name = textOf(step.name);
	const id = textOf(step.id);
	const findings: string[] = [];
	const tag = /\s\[([^\]]+)\]$/.exec(name)?.[1];
	if (tag !== undefined && !lanes.includes(tag)) {
		findings.push(`${host}: step "${name}" is tagged for unknown lane ${tag}`);
	}
	const named = nameOwner(step, lanes);
	const prefixed = idOwner(step, lanes);
	if (id !== '' && named !== prefixed) {
		findings.push(
			`${host}: step "${name}" (id ${id}) is attributed to lane ${named ?? 'none'} by its name but to lane ${prefixed ?? 'none'} by its id`,
		);
	}
	return findings;
};

const collectorFindings = (
	host: string,
	steps: readonly FoldStep[],
	lanes: readonly string[],
): string[] => {
	const findings: string[] = [];
	const collectors = steps.filter((step) =>
		textOf(step.name).includes(COLLECTOR_NAME),
	);
	for (const collector of collectors) {
		if (nameOwner(collector, lanes) === undefined) {
			findings.push(`${host}: a collector must belong to exactly one lane`);
		}
	}
	for (const lane of lanes) {
		const owned = collectors.filter(
			(collector) => nameOwner(collector, lanes) === lane,
		);
		if (owned.length > 1) {
			findings.push(`${host}: lane ${lane} has ${owned.length} collectors`);
		}
		if (owned.some((collector) => collector.env?.CI_JOB_KEY !== lane)) {
			findings.push(`${host}: lane ${lane} collector must set CI_JOB_KEY`);
		}
	}
	return findings;
};

const duplicateIdFindings = (
	host: string,
	steps: readonly FoldStep[],
): string[] => {
	const ids = steps.map((step) => textOf(step.id)).filter((id) => id !== '');
	return ids
		.filter((id, index) => ids.indexOf(id) !== index)
		.map((id) => `${host}: step id ${id} is used more than once`);
};

const foldFindings = (
	host: string,
	steps: readonly FoldStep[],
	lanes: readonly string[],
): string[] => [
	...steps.flatMap((step) => attributionFindings(host, step, lanes)),
	...collectorFindings(host, steps, lanes),
	...duplicateIdFindings(host, steps),
];

/** One lane's own step with its tag, id prefix and step references removed. */
const laneStep = <S extends FoldStep>(step: S, lane: string): S => {
	const text = JSON.stringify(step).replaceAll(
		`steps.${idPrefixOf(lane)}`,
		'steps.',
	);
	const copy = JSON.parse(text) as S;
	const tag = tagOf(lane);
	if (typeof copy.name === 'string' && copy.name.endsWith(tag)) {
		copy.name = copy.name.slice(0, -tag.length);
	}
	if (typeof copy.id === 'string' && copy.id.startsWith(idPrefixOf(lane))) {
		copy.id = copy.id.slice(idPrefixOf(lane).length);
	}
	return copy;
};

const laneSteps = <S extends FoldStep>(
	steps: readonly S[],
	lane: string,
	lanes: readonly string[],
): S[] =>
	steps.flatMap((step) => {
		const owner = nameOwner(step, lanes);
		if (owner === undefined) {
			return [step];
		}
		return owner === lane ? [laneStep(step, lane)] : [];
	});

/**
 * Replaces every folded job by one virtual job per lane key and reports the
 * attribution problems it can see. Unfolded jobs pass through untouched.
 */
export const expandFoldedJobs = <J extends { steps?: FoldStep[] }>(
	jobs: Readonly<Record<string, J>>,
	folds: CiJobFolds = CI_JOB_FOLDS,
) => {
	const expanded: Array<[string, J]> = [];
	const findings: string[] = [];
	for (const [id, job] of Object.entries(jobs)) {
		const fold = folds[id];
		if (fold === undefined) {
			expanded.push([id, job]);
			continue;
		}
		const steps = job.steps ?? [];
		findings.push(...foldFindings(id, steps, fold.lanes));
		for (const lane of fold.lanes) {
			if (lane !== id && jobs[lane] !== undefined) {
				findings.push(`${id}: lane ${lane} also exists as a separate job`);
			}
			const virtualSteps = laneSteps(steps, lane, fold.lanes);
			findings.push(...duplicateIdFindings(`${id}/${lane}`, virtualSteps));
			expanded.push([lane, { ...job, steps: virtualSteps }]);
		}
	}
	return { jobs: Object.fromEntries(expanded), findings };
};
