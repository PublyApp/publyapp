import assert from 'node:assert/strict';

import type { ESTree, Variable } from '@oxlint/plugins';
import { describe, it } from 'vitest';

import type { ScopeChain, ScopeSource } from './scope.ts';
import { resolveVariableByName } from './scope.ts';

const variable = (name: string): Variable => {
	return { name } as Variable;
};

const scope = (
	variables: readonly Variable[] = [],
	upper: ScopeChain | null = null,
): ScopeChain => {
	return {
		set: new Map(
			variables.map((entry) => {
				return [entry.name, entry];
			}),
		),
		upper,
	};
};

const sourceResolvingTo = (resolved: ScopeChain): ScopeSource => {
	return {
		getScope: () => {
			return resolved;
		},
	};
};

const identifierNode = (): ESTree.Node => {
	return { type: 'Identifier', name: 'ignored' } as ESTree.IdentifierReference;
};

describe('resolveVariableByName', () => {
	it('resolves an identifier declared in its own scope', () => {
		const declared = variable('clamped');
		const resolved = resolveVariableByName(
			sourceResolvingTo(scope([declared])),
			identifierNode(),
			'clamped',
		);

		assert.strictEqual(resolved, declared);
	});

	it('walks up to a parent scope when the name is not local', () => {
		const declared = variable('clamped');
		const resolved = resolveVariableByName(
			sourceResolvingTo(scope([], scope([declared]))),
			identifierNode(),
			'clamped',
		);

		assert.strictEqual(resolved, declared);
	});

	it('walks several ancestors and keeps the nearest declaration', () => {
		const outer = variable('clamped');
		const middle = variable('clamped');
		const resolved = resolveVariableByName(
			sourceResolvingTo(scope([], scope([middle], scope([outer])))),
			identifierNode(),
			'clamped',
		);

		assert.strictEqual(resolved, middle);
	});

	it('resolves a different name than the identifier it starts from', () => {
		const declared = variable('other');
		const resolved = resolveVariableByName(
			sourceResolvingTo(scope([declared])),
			identifierNode(),
			'other',
		);

		assert.strictEqual(resolved, declared);
	});

	it('returns null when no scope in the chain declares the name', () => {
		const resolved = resolveVariableByName(
			sourceResolvingTo(scope([], scope([variable('other')]))),
			identifierNode(),
			'clamped',
		);

		assert.strictEqual(resolved, null);
	});

	it('returns null for an empty scope chain', () => {
		const resolved = resolveVariableByName(
			sourceResolvingTo(scope()),
			identifierNode(),
			'clamped',
		);

		assert.strictEqual(resolved, null);
	});
});
