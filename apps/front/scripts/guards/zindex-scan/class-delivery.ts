import path from 'node:path';

import { classifyZUtility, stripComments } from '../check-zindex-guard.ts';
import type {
	ZIndexCandidateScanner,
	ZIndexViolation,
} from '../check-zindex-guard.ts';

/**
 * One slice of the z-index scan, extracted from `scanZIndexFile` so the
 * guard's scanner can be split into functions each within the repo's
 * cognitive-complexity cap. This module covers components 1 and 2 of the
 * scan: candidate class delivery and `@apply` directives.
 */

export type SuppressionRange = readonly [number, number];

/** Ranges of quoted CSS strings: a `z-50` inside a selector string is data. */
export const collectCssSuppressionRanges = (
	source: string,
): SuppressionRange[] => {
	const ranges: SuppressionRange[] = [];
	const stringPattern = /(["'])(?:\\.|(?!\1)[^\\])*\1/g;
	let match;
	while ((match = stringPattern.exec(source))) {
		ranges.push([match.index, match.index + match[0].length]);
	}
	return ranges;
};

const isInsideAnyRange = (
	position: number,
	ranges: ReadonlyArray<SuppressionRange>,
): boolean => {
	for (const [start, end] of ranges) {
		if (position >= start && position < end) {
			return true;
		}
	}
	return false;
};

const lineForOffset = (source: string, offset: number): number =>
	source.slice(0, offset).split('\n').length;

const rawUtilityMessage = (candidate: string): string =>
	`raw z-index utility \`${candidate}\` does not route through the ` +
	'`--publy-z-*` scale — use `z-(--publy-z-…)` (add a tier to ' +
	':root in src/styles/app.css if no existing tier fits).';

export type ClassDeliveryScan = {
	violations: ZIndexViolation[];
	positions: ReadonlyArray<{ candidate: string; position: number }>;
	canonicalScaleTokens: ReadonlySet<string> | null;
	productionCandidates: ReadonlySet<string> | null;
	suppressionRanges: ReadonlyArray<SuppressionRange>;
	relativePath: string;
	deCommented: string;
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
}: ClassDeliveryScan): void => {
	for (const { candidate, position } of positions) {
		if (classifyZUtility(candidate, canonicalScaleTokens) !== 'raw') {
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
};

// Component 2 — the extractor drops the `;`-terminated last token of an
// `@apply` directive, so the directive text is scanned directly.
export const collectApplyDirectiveViolations = ({
	violations,
	deCommented,
	canonicalScaleTokens,
	relativePath,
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
			if (classifyZUtility(token, canonicalScaleTokens) !== 'raw') {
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
	});
	if (extension === '.css') {
		collectApplyDirectiveViolations({
			violations,
			deCommented,
			canonicalScaleTokens,
			relativePath,
		});
	}
	return violations;
};
