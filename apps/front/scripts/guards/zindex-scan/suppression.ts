import { ts } from 'ts-morph';

import { SCRIPT_EXTENSIONS, scriptKindForPath } from '../check-zindex-guard.ts';

/**
 * Suppression ranges of one source file: the literal text positions a z-index
 * candidate must not be reported at (comparison operands, non-class JSX
 * attributes, literal types, CSS strings). Split out of `scanZIndexFile` so
 * the guard's scanner is a facade over small, separately measured steps.
 *
 * The node walk is a Visitor over the AST; the kind dispatch is a Strategy
 * table (`SUPPRESSION_NODE_STRATEGIES`) rather than an if/else chain, so each
 * kind's collection rule is one small function.
 */

type SuppressionRange = [number, number];

const COMPARISON_OPERATORS = new Set([
	ts.SyntaxKind.EqualsEqualsToken,
	ts.SyntaxKind.EqualsEqualsEqualsToken,
	ts.SyntaxKind.ExclamationEqualsToken,
	ts.SyntaxKind.ExclamationEqualsEqualsToken,
	ts.SyntaxKind.LessThanToken,
	ts.SyntaxKind.GreaterThanToken,
	ts.SyntaxKind.LessThanEqualsToken,
	ts.SyntaxKind.GreaterThanEqualsToken,
	ts.SyntaxKind.InKeyword,
]);

const CLASS_ATTRIBUTE_NAMES = new Set(['className', 'class']);

type SuppressionVisitContext = {
	sourceFile: ts.SourceFile;
	ranges: SuppressionRange[];
};

const addLiteralRange = (
	node: ts.Node | null | undefined,
	context: SuppressionVisitContext,
): void => {
	if (
		node != null &&
		(ts.isStringLiteral(node) ||
			ts.isNoSubstitutionTemplateLiteral(node) ||
			ts.isTemplateExpression(node))
	) {
		context.ranges.push([node.getStart(context.sourceFile), node.getEnd()]);
	}
};

const collectLiteralTypeRange = (
	node: ts.Node,
	context: SuppressionVisitContext,
): void => {
	context.ranges.push([node.getStart(context.sourceFile), node.getEnd()]);
};

const collectJsxAttributeRange = (
	node: ts.Node,
	context: SuppressionVisitContext,
): void => {
	if (!ts.isJsxAttribute(node)) {
		return;
	}
	const name =
		node.name.kind === ts.SyntaxKind.Identifier
			? node.name.text
			: node.name.getText(context.sourceFile);
	if (CLASS_ATTRIBUTE_NAMES.has(name) || node.initializer == null) {
		return;
	}
	if (ts.isStringLiteral(node.initializer)) {
		context.ranges.push([
			node.initializer.getStart(context.sourceFile),
			node.initializer.getEnd(),
		]);
	} else if (ts.isJsxExpression(node.initializer)) {
		addLiteralRange(node.initializer.expression, context);
	}
};

const collectComparisonRange = (
	node: ts.Node,
	context: SuppressionVisitContext,
): void => {
	if (!ts.isBinaryExpression(node)) {
		return;
	}
	if (!COMPARISON_OPERATORS.has(node.operatorToken.kind)) {
		return;
	}
	addLiteralRange(node.left, context);
	if (node.operatorToken.kind !== ts.SyntaxKind.InKeyword) {
		addLiteralRange(node.right, context);
	}
};

type SuppressionNodeStrategy = {
	matches: (node: ts.Node) => boolean;
	handle: (node: ts.Node, context: SuppressionVisitContext) => void;
};

const SUPPRESSION_NODE_STRATEGIES: ReadonlyArray<SuppressionNodeStrategy> = [
	{
		matches: (node) =>
			ts.isLiteralTypeNode(node) || ts.isTemplateLiteralTypeNode(node),
		handle: collectLiteralTypeRange,
	},
	{ matches: ts.isJsxAttribute, handle: collectJsxAttributeRange },
	{ matches: ts.isBinaryExpression, handle: collectComparisonRange },
];

const visitSuppressionNode = (
	node: ts.Node,
	context: SuppressionVisitContext,
): void => {
	const strategy = SUPPRESSION_NODE_STRATEGIES.find((candidate) =>
		candidate.matches(node),
	);
	strategy?.handle(node, context);
	node.forEachChild((child) => visitSuppressionNode(child, context));
};

export const collectScriptSuppressionRanges = (
	relativePath: string,
	source: string,
): SuppressionRange[] => {
	const sourceFile = ts.createSourceFile(
		relativePath,
		source,
		ts.ScriptTarget.Latest,
		true,
		scriptKindForPath(relativePath),
	);
	const context: SuppressionVisitContext = { sourceFile, ranges: [] };
	visitSuppressionNode(sourceFile, context);
	context.ranges.sort((a, b) => a[0] - b[0]);
	return context.ranges;
};

const CSS_STRING_PATTERN = /(["'])(?:\\.|(?!\1)[^\\])*\1/g;

export const collectCssSuppressionRanges = (
	source: string,
): SuppressionRange[] => {
	const ranges: SuppressionRange[] = [];
	let match;
	while ((match = CSS_STRING_PATTERN.exec(source))) {
		ranges.push([match.index, match.index + match[0].length]);
	}
	return ranges;
};

/**
 * The suppression ranges of one file. CSS suppresses quoted strings; scripts
 * suppress the literal positions the AST walk names. Every other extension
 * has no suppression of its own.
 */
export const collectSuppressionRanges = (
	extension: string,
	relativePath: string,
	content: string,
): SuppressionRange[] => {
	if (extension === '.css') {
		return collectCssSuppressionRanges(content);
	}
	if (SCRIPT_EXTENSIONS.has(extension)) {
		return collectScriptSuppressionRanges(relativePath, content);
	}
	return [];
};
