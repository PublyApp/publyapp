import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { ts } from 'ts-morph';
import { describe, expect, test } from 'vitest';

const flagsPath = fileURLToPath(new URL('./flags.ts', import.meta.url));

const visitSourceNodes = (
	sourceFile: ts.SourceFile,
	visitor: (node: ts.Node) => void,
): void => {
	const visit = (node: ts.Node): void => {
		visitor(node);
		node.forEachChild(visit);
	};

	visit(sourceFile);
};

const isImportMetaEnv = (
	node: ts.Node,
): node is ts.PropertyAccessExpression => {
	return (
		ts.isPropertyAccessExpression(node) &&
		node.name.text === 'env' &&
		ts.isMetaProperty(node.expression) &&
		node.expression.name.text === 'meta' &&
		node.expression.keywordToken === ts.SyntaxKind.ImportKeyword
	);
};

const isProcessEnv = (node: ts.Node): node is ts.PropertyAccessExpression => {
	return (
		ts.isPropertyAccessExpression(node) &&
		node.name.text === 'env' &&
		ts.isIdentifier(node.expression) &&
		node.expression.text === 'process'
	);
};

type FlagSourceFacts = {
	importMetaEnvAccesses: ts.PropertyAccessExpression[];
	computedEnvAccesses: ts.ElementAccessExpression[];
	memberEnvAccesses: ts.PropertyAccessExpression[];
	processEnvReferences: ts.PropertyAccessExpression[];
	readFlagCalls: ts.CallExpression[];
	flagProperties: ts.PropertyAssignment[];
	unrecognisedRegistryMembers: ts.ObjectLiteralElementLike[];
	readFlag: ts.ArrowFunction | undefined;
};

const isVariableNamed = (
	node: ts.Node,
	name: string,
): node is ts.VariableDeclaration =>
	ts.isVariableDeclaration(node) &&
	ts.isIdentifier(node.name) &&
	node.name.text === name;

const collectEnvAccesses = (node: ts.Node, facts: FlagSourceFacts): void => {
	if (isImportMetaEnv(node)) {
		facts.importMetaEnvAccesses.push(node);
	}

	if (ts.isElementAccessExpression(node) && isImportMetaEnv(node.expression)) {
		facts.computedEnvAccesses.push(node);
	}

	if (ts.isPropertyAccessExpression(node) && isImportMetaEnv(node.expression)) {
		facts.memberEnvAccesses.push(node);
	}

	if (isProcessEnv(node)) {
		facts.processEnvReferences.push(node);
	}
};

const collectReadFlag = (node: ts.Node, facts: FlagSourceFacts): void => {
	if (
		isVariableNamed(node, 'readFlag') &&
		node.initializer &&
		ts.isArrowFunction(node.initializer)
	) {
		facts.readFlag = node.initializer;
	}

	if (
		ts.isCallExpression(node) &&
		ts.isIdentifier(node.expression) &&
		node.expression.text === 'readFlag'
	) {
		facts.readFlagCalls.push(node);
	}
};

const registryLiteralOf = (
	node: ts.VariableDeclaration,
): ts.ObjectLiteralExpression | undefined => {
	const registry = ts.isAsExpression(node.initializer ?? node)
		? (node.initializer as ts.AsExpression).expression
		: node.initializer;

	if (registry !== undefined && ts.isObjectLiteralExpression(registry)) {
		return registry;
	}

	return undefined;
};

// Every leaf of the FEATURES registry, collected independently of how
// it is initialized — so a flag whose value comes from anywhere other
// than a direct `readFlag(...)` call is still counted here and fails
// the equality below. Counting only `readFlag` callees would let an
// aliased `const rf = readFlag; rf(...)` shrink both sides at once.
//
// Every member is walked unconditionally and anything that is not a
// plain `key: value` property is recorded as unrecognised rather than
// skipped. Skipping shrinks the leaf count and the call count together,
// which is the same escape one level down: `...{ socialProof: rf(k, X) }`
// is not a PropertyAssignment, so an earlier version of this walk let it
// through with both sides equal.
const collectRegistryBand = (
	band: ts.ObjectLiteralElementLike,
	facts: FlagSourceFacts,
): void => {
	if (
		!ts.isPropertyAssignment(band) ||
		!ts.isObjectLiteralExpression(band.initializer)
	) {
		facts.unrecognisedRegistryMembers.push(band);
		return;
	}

	for (const flag of band.initializer.properties) {
		if (ts.isPropertyAssignment(flag)) {
			facts.flagProperties.push(flag);
		} else {
			facts.unrecognisedRegistryMembers.push(flag);
		}
	}
};

const collectRegistry = (node: ts.Node, facts: FlagSourceFacts): void => {
	if (
		!isVariableNamed(node, 'FEATURES') ||
		(ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export) === 0
	) {
		return;
	}

	for (const band of registryLiteralOf(node)?.properties ?? []) {
		collectRegistryBand(band, facts);
	}
};

const collectFlagSourceFacts = (sourceFile: ts.SourceFile): FlagSourceFacts => {
	const facts: FlagSourceFacts = {
		importMetaEnvAccesses: [],
		computedEnvAccesses: [],
		memberEnvAccesses: [],
		processEnvReferences: [],
		readFlagCalls: [],
		flagProperties: [],
		unrecognisedRegistryMembers: [],
		readFlag: undefined,
	};

	visitSourceNodes(sourceFile, (node) => {
		collectEnvAccesses(node, facts);
		collectReadFlag(node, facts);
		collectRegistry(node, facts);
	});

	return facts;
};

describe('feature flag source contract', () => {
	test('keeps every build-time default explicit and isolated', async () => {
		const source = await readFile(flagsPath, 'utf8');
		const sourceFile = ts.createSourceFile(
			flagsPath,
			source,
			ts.ScriptTarget.Latest,
			true,
			ts.ScriptKind.TS,
		);
		const {
			importMetaEnvAccesses,
			computedEnvAccesses,
			memberEnvAccesses,
			processEnvReferences,
			readFlagCalls,
			flagProperties,
			unrecognisedRegistryMembers,
			readFlag,
		} = collectFlagSourceFacts(sourceFile);

		expect(importMetaEnvAccesses).toHaveLength(1);
		expect(computedEnvAccesses).toHaveLength(1);
		expect(memberEnvAccesses).toHaveLength(0);
		expect(processEnvReferences).toHaveLength(0);
		expect(readFlag).toBeDefined();
		expect(flagProperties.length).toBeGreaterThan(0);
		// A spread, shorthand, getter or method in the registry is not something
		// this walk can count, and staying silent about it would shrink both
		// sides of the equality below in step.
		expect(
			unrecognisedRegistryMembers.map((member) => member.getText()),
		).toEqual([]);
		// Pins the two together: one direct `readFlag(...)` call per registry
		// leaf, so no flag can be given a value by any other route.
		expect(readFlagCalls).toHaveLength(flagProperties.length);
		for (const flag of flagProperties) {
			expect(
				ts.isCallExpression(flag.initializer) &&
					ts.isIdentifier(flag.initializer.expression) &&
					flag.initializer.expression.text === 'readFlag',
			).toBe(true);
		}

		if (readFlag === undefined) {
			return;
		}

		const computedEnvAccess = computedEnvAccesses[0];
		expect(computedEnvAccess).toBeDefined();
		expect(
			computedEnvAccess !== undefined &&
				computedEnvAccess.pos >= readFlag.pos &&
				computedEnvAccess.end <= readFlag.end,
		).toBe(true);
		expect(
			computedEnvAccess?.argumentExpression !== undefined &&
				ts.isIdentifier(computedEnvAccess.argumentExpression) &&
				computedEnvAccess.argumentExpression.text === 'envKey',
		).toBe(true);

		for (const call of readFlagCalls) {
			expect(call.arguments.length).toBeGreaterThanOrEqual(2);
			const defaultValue = call.arguments[1];
			expect(
				defaultValue?.kind === ts.SyntaxKind.TrueKeyword ||
					defaultValue?.kind === ts.SyntaxKind.FalseKeyword,
			).toBe(true);
		}
	});
});
