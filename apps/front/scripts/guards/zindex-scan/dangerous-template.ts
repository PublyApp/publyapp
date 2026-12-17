import { ts } from 'ts-morph';

import { isInsideAnyRange, lineForOffset } from './shared.ts';
import type { ZIndexViolation } from './shared.ts';

/**
 * Component 3 of the z-index scan: a class-delivery template literal that
 * assembles a z-index utility across a `${…}` boundary. Split out of
 * `scanZIndexFile`; the caller hands it the parsed source and its suppressed
 * ranges.
 */

// Component 3 pattern. A class-delivery template literal assembles a z-index
// utility across a `${…}` boundary when one of its static literal parts ends,
// at a token boundary, in a `z-`, `z-[` or `z-(` prefix — the substitution
// then supplies the value part (`z-${level}`, `z-[${value}]`, `-z-${value}`).
// A `-` immediately before `z` is *not* a boundary, so a custom class like
// `` `foo-z-${x}` `` stays clean while the negative `-z-` form is caught.
const DANGEROUS_TEMPLATE_PART_PATTERN = /(?:^|[\s:]|!)-?z-(?:\[|\(|$)/;

type DangerousTemplateScan = {
	sourceFile: ts.SourceFile;
	content: string;
	relativePath: string;
	suppressionRanges: ReadonlyArray<readonly [number, number]>;
};

export const collectDangerousTemplateViolations = ({
	sourceFile,
	content,
	relativePath,
	suppressionRanges,
}: DangerousTemplateScan): ZIndexViolation[] => {
	const violations: ZIndexViolation[] = [];
	const visit = (node: ts.Node): void => {
		if (ts.isTemplateExpression(node)) {
			const start = node.getStart(sourceFile);
			if (!isInsideAnyRange(start, suppressionRanges)) {
				const literalParts = [
					node.head.text,
					...node.templateSpans.map((span) => span.literal.text),
				];
				if (
					literalParts.some((part) =>
						DANGEROUS_TEMPLATE_PART_PATTERN.test(part.trimEnd()),
					)
				) {
					violations.push({
						ruleId: 'z-index-utility-not-on-scale',
						message:
							'dynamically assembles a z-index utility across a template ' +
							'substitution (`z-${…}`) — use the static ' +
							'`z-(--publy-z-…)` scale instead.',
						file: relativePath,
						line: lineForOffset(content, start),
						source: node.getText(sourceFile),
					});
				}
			}
		}
		node.forEachChild(visit);
	};
	visit(sourceFile);
	return violations;
};
