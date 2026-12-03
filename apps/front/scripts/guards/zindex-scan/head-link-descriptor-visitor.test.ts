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

const contextFor = (sourceFile: ts.SourceFile): HeadDescriptorContext => ({
	sourceFile,
	propertyName: (name) => {
		if (ts.isIdentifier(name)) {
			return name.text;
		}
		return ts.isStringLiteral(name) ? name.text : null;
	},
	unwrap: (node) => node ?? null,
	resolveModuleConstFixpoint: (node) => node ?? null,
	nearestBinding: () => null,
});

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
