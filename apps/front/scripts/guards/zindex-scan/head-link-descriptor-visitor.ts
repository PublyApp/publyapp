import { ts } from 'ts-morph';

/**
 * The framework head link descriptors a file provably hands to a route
 * creator. A `<link>`/`rel`-`href` object is policed only when it sits in the
 * `links` array of a `head:` slot of a route config object that reaches
 * `createRootRoute(...)` / `createRoute(...)` — directly or through a
 * module-scope const alias.
 *
 * Split out of `scanZIndexFile`: the two whole-file collections (route
 * configs, `head:` slots) are one Visitor traversal, and the per-node
 * question is the visitor's public entry point. The Visitor keeps the
 * resolution callbacks (`unwrap`, const fixpoint, binding lookup) injected so
 * this module does not import the 5,000-line guard.
 */

export type HeadDescriptorContext = {
	sourceFile: ts.SourceFile;
	propertyName: (name: ts.Node) => string | null;
	unwrap: (node: ts.Node | null | undefined) => ts.Node | null;
	resolveModuleConstFixpoint: (
		node: ts.Node | null | undefined,
	) => ts.Node | null;
	nearestBinding: (node: ts.Node, name: string) => ts.Node | null;
};

type HeadFunction = ts.SignatureDeclaration;

// The TanStack route-creator family whose config argument `<HeadContent>`
// renders. `createRootRouteWithContext<...>()({...})` is the outer call of a
// call chain; every call chain unwraps to one of these names.
const ROUTE_CREATOR_NAMES = new Set([
	'createRootRoute',
	'createRootRouteWithContext',
	'createRoute',
	'createRouteWithContext',
]);

export class HeadLinkDescriptorVisitor {
	readonly #context: HeadDescriptorContext;
	readonly #routeConfigObjectLiterals = new Set<ts.ObjectLiteralExpression>();
	readonly #headFunctionByConfigObject = new Map<
		ts.ObjectLiteralExpression,
		HeadFunction | null
	>();

	constructor(context: HeadDescriptorContext) {
		this.#context = context;
		this.#collectRouteConfigs(context.sourceFile);
		this.#collectHeadSlots(context.sourceFile);
	}

	/** Whether the node is a `rel`/`href` descriptor of a provable head slot. */
	isHeadConfiguredLinkDescriptor(node: ts.Node): boolean {
		const arrayNode = node.parent;
		if (arrayNode == null || !ts.isArrayLiteralExpression(arrayNode)) {
			return false;
		}
		if (
			arrayNode.parent == null ||
			!ts.isPropertyAssignment(arrayNode.parent) ||
			this.#context.propertyName(arrayNode.parent.name) !== 'links'
		) {
			return false;
		}
		const linksOwnerObject = arrayNode.parent.parent;
		return (
			linksOwnerObject != null &&
			ts.isObjectLiteralExpression(linksOwnerObject) &&
			this.#isHeadConfigObject(linksOwnerObject)
		);
	}

	// Computed once per file: every object literal that provably serves as a
	// route config — the config argument of a route-creator call, directly or
	// through a module-scope const alias chain (`const config = {...};
	// createRootRoute(config)`).
	#collectRouteConfigs(node: ts.Node): void {
		if (ts.isCallExpression(node) && this.#isRouteCreatorCall(node)) {
			for (const argument of node.arguments) {
				this.#recordRouteConfigArgument(argument);
			}
		}
		node.forEachChild((child) => this.#collectRouteConfigs(child));
	}

	#recordRouteConfigArgument(argument: ts.Node): void {
		const unwrapped = this.#context.unwrap(argument);
		if (unwrapped == null) {
			return;
		}
		if (ts.isObjectLiteralExpression(unwrapped)) {
			this.#routeConfigObjectLiterals.add(unwrapped);
			return;
		}
		if (ts.isIdentifier(unwrapped)) {
			const fixpoint = this.#context.resolveModuleConstFixpoint(unwrapped);
			if (fixpoint != null && ts.isObjectLiteralExpression(fixpoint)) {
				this.#routeConfigObjectLiterals.add(fixpoint);
			}
		}
	}

	#isRouteCreatorCall(node: ts.Node): boolean {
		if (!ts.isCallExpression(node)) {
			return false;
		}
		let callee = this.#context.unwrap(node.expression);
		while (callee != null && ts.isCallExpression(callee)) {
			callee = this.#context.unwrap(callee.expression);
		}
		if (callee == null) {
			return false;
		}
		if (ts.isIdentifier(callee)) {
			return ROUTE_CREATOR_NAMES.has(callee.text);
		}
		if (ts.isPropertyAccessExpression(callee)) {
			return ROUTE_CREATOR_NAMES.has(callee.name.text);
		}
		return false;
	}

	// Computed once per file: every `head:` property assignment mapped to the
	// head function its value provably is (null when unprovable).
	#collectHeadSlots(node: ts.Node): void {
		if (ts.isPropertyAssignment(node) && this.#isHeadPropertyAssignment(node)) {
			const configObject = node.parent;
			if (ts.isObjectLiteralExpression(configObject)) {
				this.#headFunctionByConfigObject.set(
					configObject,
					this.#headFunctionValueOf(node.initializer),
				);
			}
		}
		node.forEachChild((child) => this.#collectHeadSlots(child));
	}

	#isHeadPropertyAssignment(node: ts.Node | null | undefined): boolean {
		return (
			node != null &&
			ts.isPropertyAssignment(node) &&
			this.#context.propertyName(node.name) === 'head'
		);
	}

	// The head function a `head:` value provably is: an inline arrow or
	// function expression, a module-scope const chain resolving to one
	// (`head: routeHead` — a normal, genuine route path), or a function
	// declaration. Returns null when the value's identity is unprovable.
	#headFunctionValueOf(valueNode: ts.Node): HeadFunction | null {
		const unwrapped = this.#context.unwrap(valueNode);
		if (unwrapped == null) {
			return null;
		}
		if (ts.isArrowFunction(unwrapped) || ts.isFunctionExpression(unwrapped)) {
			return unwrapped;
		}
		if (ts.isIdentifier(unwrapped)) {
			const fixpoint = this.#context.resolveModuleConstFixpoint(unwrapped);
			if (
				fixpoint != null &&
				(ts.isArrowFunction(fixpoint) || ts.isFunctionExpression(fixpoint))
			) {
				return fixpoint;
			}
			const binding = this.#context.nearestBinding(unwrapped, unwrapped.text);
			if (binding != null && ts.isFunctionDeclaration(binding)) {
				return binding;
			}
		}
		return null;
	}

	// The object containing the `links:` array must be the returned object of
	// the head function — inline, block-bodied, or supplied by identifier —
	// and that head function must sit in a `head:` slot of a route config
	// object the file provably hands to a route creator.
	#isHeadConfigObject(configObject: ts.ObjectLiteralExpression): boolean {
		const headFunction = this.#enclosingHeadFunction(configObject);
		if (headFunction == null) {
			return false;
		}
		// The inline spelling: the head function is the value of a `head:`
		// slot directly.
		const slotParent = this.#transparentWrapperParent(headFunction);
		if (this.#isHeadPropertyAssignment(slotParent)) {
			return (
				ts.isObjectLiteralExpression(slotParent.parent) &&
				this.#routeConfigObjectLiterals.has(slotParent.parent)
			);
		}
		// The identifier spelling: a `head:` slot elsewhere in the file whose
		// value resolves to this head function.
		for (const [
			candidateConfig,
			candidateHead,
		] of this.#headFunctionByConfigObject) {
			if (
				candidateHead === headFunction &&
				this.#routeConfigObjectLiterals.has(candidateConfig)
			) {
				return true;
			}
		}
		return false;
	}

	#enclosingHeadFunction(
		configObject: ts.ObjectLiteralExpression,
	): HeadFunction | null {
		const parent = this.#transparentWrapperParent(configObject);
		if (parent == null) {
			return null;
		}
		if (ts.isArrowFunction(parent) || ts.isFunctionExpression(parent)) {
			return parent;
		}
		if (!ts.isReturnStatement(parent)) {
			return null;
		}
		// A block-bodied head function: `head: () => { return {...}; }`.
		const block = parent.parent;
		if (block == null || !ts.isBlock(block)) {
			return null;
		}
		let cursor = block.parent;
		while (cursor != null && !ts.isFunctionLike(cursor)) {
			cursor = cursor.parent;
		}
		return cursor ?? null;
	}

	// Walks past parentheses that wrap a node (`({...})`), returning the
	// node's effective parent.
	#transparentWrapperParent(node: ts.Node): ts.Node {
		let current = node;
		while (
			current != null &&
			current.parent != null &&
			ts.isParenthesizedExpression(current.parent) &&
			current.parent.expression === current
		) {
			current = current.parent;
		}
		return current.parent;
	}
}
