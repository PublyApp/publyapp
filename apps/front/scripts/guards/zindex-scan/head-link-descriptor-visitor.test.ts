import assert from 'node:assert/strict';
import test from 'node:test';

import { ts } from 'ts-morph';

import {
	HeadLinkDescriptorVisitor,
	type HeadDescriptorContext,
} from './head-link-descriptor-visitor.ts';

const sourceFileFor = (source: string) =>
	ts.createSourceFile(
		'fixture.tsx',
		source,
		ts.ScriptTarget.Latest,
		true,
		ts.ScriptKind.TSX,
	);

// Local stand-ins for the guard's module-const, unwrap and binding resolvers: simpler than the
// real ones (no shadowing check, `let`/`var` accepted, fewer binding kinds). Sharing the real
// resolvers is #2832.
const moduleConstsFor = (
	sourceFile: ts.SourceFile,
): Map<string, ts.Expression> => {
	const moduleConsts = new Map<string, ts.Expression>();
	for (const statement of sourceFile.statements) {
		if (!ts.isVariableStatement(statement)) {
			continue;
		}
		for (const declaration of statement.declarationList.declarations) {
			if (
				ts.isIdentifier(declaration.name) &&
				declaration.initializer != null
			) {
				moduleConsts.set(declaration.name.text, declaration.initializer);
			}
		}
	}
	return moduleConsts;
};

const unwrapExpression = (node: ts.Node | null | undefined): ts.Node | null => {
	let expression = node;
	while (
		expression != null &&
		(ts.isParenthesizedExpression(expression) ||
			ts.isAsExpression(expression) ||
			ts.isTypeAssertionExpression(expression) ||
			ts.isNonNullExpression(expression) ||
			ts.isSatisfiesExpression(expression))
	) {
		expression = expression.expression;
	}
	return expression ?? null;
};

const resolveModuleConstFixpoint = (
	node: ts.Node | null | undefined,
	moduleConsts: ReadonlyMap<string, ts.Expression>,
	visited: ReadonlySet<string> = new Set(),
): ts.Node | null => {
	const expression = unwrapExpression(node);
	if (expression == null) {
		return null;
	}
	if (!ts.isIdentifier(expression)) {
		return expression;
	}
	if (visited.has(expression.text)) {
		return null;
	}
	const initializer = moduleConsts.get(expression.text);
	if (initializer == null) {
		return null;
	}
	const next = new Set(visited);
	next.add(expression.text);
	return resolveModuleConstFixpoint(initializer, moduleConsts, next);
};

const variableDeclarationNamed = (
	statement: ts.Node,
	name: string,
): ts.VariableDeclaration | null => {
	if (!ts.isVariableStatement(statement)) {
		return null;
	}
	for (const declaration of statement.declarationList.declarations) {
		if (ts.isIdentifier(declaration.name) && declaration.name.text === name) {
			return declaration;
		}
	}
	return null;
};

const bindingInScope = (
	scope: ts.SourceFile | ts.Block,
	name: string,
): ts.Node | null => {
	for (const statement of scope.statements) {
		const declaration = variableDeclarationNamed(statement, name);
		if (declaration != null) {
			return declaration;
		}
		if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) {
			return statement;
		}
	}
	return null;
};

const nearestBinding = (node: ts.Node, name: string): ts.Node | null => {
	let scope: ts.Node | null | undefined = node.parent;
	while (scope != null) {
		if (ts.isSourceFile(scope) || ts.isBlock(scope)) {
			const binding = bindingInScope(scope, name);
			if (binding != null) {
				return binding;
			}
		}
		scope = scope.parent;
	}
	return null;
};

const propertyNameFor = (name: ts.Node): string | null => {
	if (ts.isIdentifier(name)) {
		return name.text;
	}
	return ts.isStringLiteral(name) ? name.text : null;
};

const contextFor = (sourceFile: ts.SourceFile): HeadDescriptorContext => {
	const moduleConsts = moduleConstsFor(sourceFile);
	return {
		sourceFile,
		propertyName: propertyNameFor,
		unwrap: unwrapExpression,
		resolveModuleConstFixpoint: (node) =>
			resolveModuleConstFixpoint(node, moduleConsts),
		nearestBinding,
	};
};

const findLinkDescriptor = (
	sourceFile: ts.SourceFile,
): ts.ObjectLiteralExpression | null => {
	let found: ts.ObjectLiteralExpression | null = null;
	const visit = (node: ts.Node): void => {
		if (found != null) {
			return;
		}
		if (
			ts.isObjectLiteralExpression(node) &&
			node.properties.some(
				(property) =>
					ts.isPropertyAssignment(property) &&
					ts.isIdentifier(property.name) &&
					property.name.text === 'href',
			)
		) {
			found = node;
			return;
		}
		node.forEachChild(visit);
	};
	visit(sourceFile);
	return found;
};

const isPolices = (source: string): boolean => {
	const sourceFile = sourceFileFor(source);
	const descriptor = findLinkDescriptor(sourceFile);
	assert.notEqual(descriptor, null, 'fixture has no rel/href object');
	return new HeadLinkDescriptorVisitor(
		contextFor(sourceFile),
	).isHeadConfiguredLinkDescriptor(descriptor as ts.ObjectLiteralExpression);
};

void test('head descriptors: an inline head links array reaches a route creator', () => {
	assert.equal(
		isPolices(
			[
				'createRootRoute({',
				"  head: () => ({ links: [{ rel: 'stylesheet', href: '/x.css' }] }),",
				'});',
			].join('\n'),
		),
		true,
	);
});

void test('head descriptors: a call-chain route creator is still a route creator', () => {
	assert.equal(
		isPolices(
			[
				'createRootRouteWithContext<Context>()({',
				"  head: () => ({ links: [{ rel: 'stylesheet', href: '/x.css' }] }),",
				'});',
			].join('\n'),
		),
		true,
	);
});

void test('head descriptors: a links array outside any route creator is inert', () => {
	assert.equal(
		isPolices(
			[
				"const config = { links: [{ rel: 'stylesheet', href: '/x.css' }] };",
				'export const x = config;',
			].join('\n'),
		),
		false,
	);
});

void test('head descriptors: a head slot outside the links array is inert', () => {
	assert.equal(
		isPolices(
			[
				"const meta = { rel: 'stylesheet', href: '/x.css' };",
				'createRootRoute({ head: () => ({ meta: [meta] }) });',
			].join('\n'),
		),
		false,
	);
});

void test('head descriptors: a block-bodied head function is recognized', () => {
	assert.equal(
		isPolices(
			[
				'createRootRoute({',
				'  head: () => {',
				"    return { links: [{ rel: 'stylesheet', href: '/x.css' }] };",
				'  },',
				'});',
			].join('\n'),
		),
		true,
	);
});

void test('head descriptors: a parenthesized head payload is recognized', () => {
	assert.equal(
		isPolices(
			[
				'createRootRoute({',
				"  head: () => (({ links: [{ rel: 'stylesheet', href: '/x.css' }] })),",
				'});',
			].join('\n'),
		),
		true,
	);
});

void test('head descriptors: a module-scope const alias reaches the route config', () => {
	assert.equal(
		isPolices(
			[
				'const config = {',
				"  head: () => ({ links: [{ rel: 'stylesheet', href: '/x.css' }] }),",
				'};',
				'createRootRoute(config);',
			].join('\n'),
		),
		true,
	);
});

void test('head descriptors: a module-scope const arrow head value is resolved', () => {
	assert.equal(
		isPolices(
			[
				'const routeHead = () => ({',
				"  links: [{ rel: 'stylesheet', href: '/x.css' }],",
				'});',
				'createRootRoute({ head: routeHead });',
			].join('\n'),
		),
		true,
	);
});

void test('head descriptors: a function declaration head value is resolved', () => {
	assert.equal(
		isPolices(
			[
				'function routeHead() {',
				"  return { links: [{ rel: 'stylesheet', href: '/x.css' }] };",
				'}',
				'createRootRoute({ head: routeHead });',
			].join('\n'),
		),
		true,
	);
});

void test('head descriptors: a const arrow outside any route creator stays inert', () => {
	assert.equal(
		isPolices(
			[
				'const routeHead = () => ({',
				"  links: [{ rel: 'stylesheet', href: '/x.css' }],",
				'});',
				'export const head = routeHead;',
			].join('\n'),
		),
		false,
	);
});
