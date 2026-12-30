import path from 'node:path';

import { isInsideAnyRange, lineForOffset, stripComments } from './shared.ts';
import type {
	ClassifyZUtility,
	ZIndexCandidateScanner,
	ZIndexViolation,
} from './shared.ts';

/**
 * One slice of the z-index scan, extracted from `scanZIndexFile` so the
 * guard's scanner can be split into functions each within the repo's
 * cognitive-complexity cap. This module covers components 1 and 2 of the
 * scan: candidate class delivery and `@apply` directives. The candidate
 * classifier is injected by the guard, so this module does not import the
 * guard.
 */

type SuppressionRange = readonly [number, number];

const rawUtilityMessage = (candidate: string): string =>
	`raw z-index utility \`${candidate}\` does not route through the ` +
	'`--publy-z-*` scale — use `z-(--publy-z-…)` (add a tier to ' +
	':root in src/styles/app.css if no existing tier fits).';

/** Layers radan-ui's shared frame draws itself, reviewed once; each entry is bound to its file and exact utilities. */
const DEPENDENCY_Z_UTILITIES: ReadonlyArray<{
	file: RegExp;
	candidates: ReadonlySet<string>;
}> = [
	{
		file: /^node_modules\/@radandevist\/radan-ui\/dist\/web\/app-shell\.js$/,
		candidates: new Set(['z-(--rail-layer,1)', 'z-(--tooltip-layer,50)']),
	},
	{
		file: /^node_modules\/@radandevist\/radan-ui\/dist\/web\/_chunks\/phone-top-bar\.web-[\w-]+\.js$/,
		candidates: new Set(['z-30', 'max-md:z-[45]', 'max-md:z-[46]']),
	},
	{
		file: /^node_modules\/@radandevist\/radan-ui\/dist\/web\/responsive-menu\.js$/,
		candidates: new Set(['z-(--menu-layer,var(--sheet-layer,50))']),
	},
	{
		// The table's inner layers (header, pinned first column, totals): its frame is `isolate`, so they stay inside it.
		file: /^node_modules\/@radandevist\/radan-ui\/dist\/web\/data-table\.js$/,
		candidates: new Set([
			'z-10',
			'z-3',
			'z-4',
			'first:z-1',
			'first:z-2',
			'first:z-3',
		]),
	},
	{
		file: /^node_modules\/@radandevist\/radan-ui\/dist\/web\/_chunks\/sheet\.(?:web|variants)-[\w-]+\.js$/,
		candidates: new Set([
			'z-(--sheet-layer,50)',
			'z-10',
			'focus-visible:z-[2]',
		]),
	},
	{
		file: /^node_modules\/@radandevist\/radan-ui\/dist\/web\/_chunks\/sheet\.variants-[\w-]+\.js$/,
		candidates: new Set(['z-(--sheet-layer,50)', 'z-10']),
	},
	{
		file: /^node_modules\/@radandevist\/radan-ui\/dist\/web\/(?:_chunks\/alert-dialog\.web-[\w-]+|add-panel)\.js$/,
		candidates: new Set(['z-(--sheet-layer,50)']),
	},
];

const isDependencyZUtility = (relativePath: string, candidate: string) =>
	DEPENDENCY_Z_UTILITIES.some(
		(entry) => entry.file.test(relativePath) && entry.candidates.has(candidate),
	);

export type ClassDeliveryScan = {
	violations: ZIndexViolation[];
	positions: ReadonlyArray<{ candidate: string; position: number }>;
	canonicalScaleTokens: ReadonlySet<string> | null;
	productionCandidates: ReadonlySet<string> | null;
	suppressionRanges: ReadonlyArray<SuppressionRange>;
	relativePath: string;
	deCommented: string;
	classify: ClassifyZUtility;
};

// Content-mode extraction (`getCandidatesWithPositions`) is a superset of the
// disk-mode `scanner.scan()` result the production compiler actually
// recognises. The membership filter drops candidates the production build
// would never emit, so the pass reports only real shipped rules. Removing it
// only makes the guard *stricter* (more false positives), never green on a
// shipped raw value — it exists to keep the guard honest, not to widen the
// door.
export const collectClassDeliveryViolations = ({
	violations,
	positions,
	canonicalScaleTokens,
	productionCandidates,
	suppressionRanges,
	relativePath,
	deCommented,
	classify,
}: ClassDeliveryScan): void => {
	for (const { candidate, position } of positions) {
		if (classify(candidate, canonicalScaleTokens) !== 'raw') {
			continue;
		}
		if (isDependencyZUtility(relativePath, candidate)) {
			continue;
		}
		if (productionCandidates != null && !productionCandidates.has(candidate)) {
			continue;
		}
		if (isInsideAnyRange(position, suppressionRanges)) {
			continue;
		}
		violations.push({
			ruleId: 'z-index-utility-not-on-scale',
			message: rawUtilityMessage(candidate),
			file: relativePath,
			line: lineForOffset(deCommented, position),
			source: candidate,
		});
	}
};

export type ApplyDirectiveScan = {
	violations: ZIndexViolation[];
	deCommented: string;
	canonicalScaleTokens: ReadonlySet<string> | null;
	relativePath: string;
	classify: ClassifyZUtility;
};

// Component 2 — the extractor drops the `;`-terminated last token of an
// `@apply` directive, so the directive text is scanned directly.
export const collectApplyDirectiveViolations = ({
	violations,
	deCommented,
	canonicalScaleTokens,
	relativePath,
	classify,
}: ApplyDirectiveScan): void => {
	const applyPattern = /@apply\b([^;]*)/g;
	let applyMatch;
	while ((applyMatch = applyPattern.exec(deCommented))) {
		const directive = applyMatch[1];
		const offset =
			applyMatch.index +
			deCommented
				.slice(applyMatch.index, applyMatch.index + applyMatch[0].length)
				.indexOf(directive);
		for (const token of directive.split(/\s+/).filter(Boolean)) {
			if (classify(token, canonicalScaleTokens) !== 'raw') {
				continue;
			}
			violations.push({
				ruleId: 'z-index-utility-not-on-scale',
				message:
					`raw z-index utility \`${token}\` in @apply does not route through ` +
					'the `--publy-z-*` scale.',
				file: relativePath,
				line: lineForOffset(deCommented, offset),
				source: `@apply ${directive.trim()}`,
			});
		}
	}
};

export type ClassDeliveryFileScan = {
	scanner: ZIndexCandidateScanner;
	relativePath: string;
	content: string;
	canonicalScaleTokens: ReadonlySet<string> | null;
	productionCandidates: ReadonlySet<string> | null;
	suppressionRanges: ReadonlyArray<SuppressionRange>;
	classify: ClassifyZUtility;
	checkClassDelivery?: boolean;
};

/**
 * The first two components of `scanZIndexFile` for one file. The caller owns
 * suppression ranges: scripts and CSS derive them differently, and the
 * script half is not part of this slice.
 */
export const scanClassDelivery = ({
	scanner,
	relativePath,
	content,
	canonicalScaleTokens,
	productionCandidates,
	suppressionRanges,
	classify,
	checkClassDelivery = true,
}: ClassDeliveryFileScan): ZIndexViolation[] => {
	const violations: ZIndexViolation[] = [];
	if (!checkClassDelivery) {
		return violations;
	}

	const extension = path.extname(relativePath);
	const deCommented = stripComments(content);
	const positions = scanner.getCandidatesWithPositions({
		file: relativePath,
		content: deCommented,
		extension: extension.replace(/^\./, ''),
	});
	collectClassDeliveryViolations({
		violations,
		positions,
		canonicalScaleTokens,
		productionCandidates,
		suppressionRanges,
		relativePath,
		deCommented,
		classify,
	});
	if (extension === '.css') {
		collectApplyDirectiveViolations({
			violations,
			deCommented,
			canonicalScaleTokens,
			relativePath,
			classify,
		});
	}
	return violations;
};
