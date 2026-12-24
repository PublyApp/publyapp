/**
 * Shared AST type guards for PublyApp lint rules.
 *
 * Imports the real ESTree node types from `@oxlint/plugins` and provides
 * narrowing helpers so rule code can navigate the AST with proper types
 * instead of escape hatches.
 */
import type { ESTree } from '@oxlint/plugins';

// ---------------------------------------------------------------------------
// Rule context
// ---------------------------------------------------------------------------

/**
 * Read the linted file name off an oxlint rule context.
 * Empty string when the runtime context carries no file name.
 */
export const getContextFilename = (context: {
	readonly filename?: unknown;
}): string => {
	return typeof context.filename === 'string' ? context.filename : '';
};

// ---------------------------------------------------------------------------
// Statement / declaration narrowers
// ---------------------------------------------------------------------------

/** True when `node` is an `ImportDeclaration`. */
export const isImportDeclaration = (
	node: ESTree.Node,
): node is ESTree.ImportDeclaration => {
	return node.type === 'ImportDeclaration';
};
