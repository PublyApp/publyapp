/**
 * Shared oxlint scope helpers for PublyApp lint rules.
 *
 * Rules resolve identifiers through the scope manager in several places; this
 * module owns the walk so each rule does not re-implement it.
 */
import type { ESTree, Variable } from '@oxlint/plugins';

/** The slice of an oxlint scope the resolver walks. */
export interface ScopeChain {
	readonly set: ReadonlyMap<string, Variable>;
	readonly upper: ScopeChain | null;
}

/** The slice of `SourceCode` the resolver needs: scope lookup for a node. */
export interface ScopeSource {
	getScope(node: ESTree.Node): ScopeChain;
}

/** Resolve a variable by name from a node's own scope, then its ancestors. */
export const resolveVariableByName = (
	sourceCode: ScopeSource,
	node: ESTree.Node,
	name: string,
): Variable | null => {
	let scope: ScopeChain | null = sourceCode.getScope(node);
	while (scope !== null) {
		const variable = scope.set.get(name);
		if (variable !== undefined) {
			return variable;
		}
		scope = scope.upper;
	}
	return null;
};

/** Resolve an identifier to its variable by walking the scope chain upward. */
export const resolveVariable = (
	sourceCode: ScopeSource,
	identifier: ESTree.IdentifierReference,
): Variable | null =>
	resolveVariableByName(sourceCode, identifier, identifier.name);
