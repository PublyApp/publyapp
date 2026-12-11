/**
 * @vitest-environment jsdom
 *
 * Drawer surface flex chain guard (#990): component kits, accessors, array tracing and display:contents wrappers.
 * One slice of the former drawer-form.test.tsx; the scanner, fixtures and
 * helpers live in drawer-form-guard-support.ts.
 */
import { unlinkSync, writeFileSync } from 'node:fs';

import { SyntaxKind } from 'ts-morph';
import { describe, expect, test } from 'vitest';

import {
	TEMPORARY_ALIASED_MUTATED_ARRAY_KIT_DRAWER_FILE,
	TEMPORARY_ALIASED_MUTATED_ARRAY_KIT_DRAWER_PATH,
	TEMPORARY_ALIASED_MUTATED_ARRAY_KIT_DRAWER_SOURCE,
	TEMPORARY_ARRAY_KIT_CLEAN_DRAWER_FILE,
	TEMPORARY_ARRAY_KIT_CLEAN_DRAWER_PATH,
	TEMPORARY_ARRAY_KIT_CLEAN_DRAWER_SOURCE,
	TEMPORARY_ARRAY_KIT_DRAWER_FILE,
	TEMPORARY_ARRAY_KIT_DRAWER_PATH,
	TEMPORARY_ARRAY_KIT_DRAWER_SOURCE,
	TEMPORARY_CONTENTS_BOX_RESTORING_FILE,
	TEMPORARY_CONTENTS_BOX_RESTORING_PATH,
	TEMPORARY_CONTENTS_BOX_RESTORING_SOURCE,
	TEMPORARY_CONTENTS_BOX_RESTORING_TABLE_CELL_FILE,
	TEMPORARY_CONTENTS_BOX_RESTORING_TABLE_CELL_PATH,
	TEMPORARY_CONTENTS_BOX_RESTORING_TABLE_CELL_SOURCE,
	TEMPORARY_CONTENTS_STYLE_CLEAN_FILE,
	TEMPORARY_CONTENTS_STYLE_CLEAN_PATH,
	TEMPORARY_CONTENTS_STYLE_CLEAN_SOURCE,
	TEMPORARY_CONTENTS_STYLE_NON_DISPLAY_FILE,
	TEMPORARY_CONTENTS_STYLE_NON_DISPLAY_PATH,
	TEMPORARY_CONTENTS_STYLE_NON_DISPLAY_SOURCE,
	TEMPORARY_CONTENTS_STYLE_RESTORING_FILE,
	TEMPORARY_CONTENTS_STYLE_RESTORING_PATH,
	TEMPORARY_CONTENTS_STYLE_RESTORING_SOURCE,
	TEMPORARY_CONTENTS_STYLE_SPREAD_RESTORING_FILE,
	TEMPORARY_CONTENTS_STYLE_SPREAD_RESTORING_PATH,
	TEMPORARY_CONTENTS_STYLE_SPREAD_RESTORING_SOURCE,
	TEMPORARY_CONTENTS_STYLE_UNDECIDABLE_FILE,
	TEMPORARY_CONTENTS_STYLE_UNDECIDABLE_PATH,
	TEMPORARY_CONTENTS_STYLE_UNDECIDABLE_SOURCE,
	TEMPORARY_CONTENTS_WRAPPER_BROKEN_FILE,
	TEMPORARY_CONTENTS_WRAPPER_BROKEN_PATH,
	TEMPORARY_CONTENTS_WRAPPER_BROKEN_SOURCE,
	TEMPORARY_CONTENTS_WRAPPER_CLEAN_FILE,
	TEMPORARY_CONTENTS_WRAPPER_CLEAN_PATH,
	TEMPORARY_CONTENTS_WRAPPER_CLEAN_SOURCE,
	TEMPORARY_CROSSFILE_CONST_KIT_CLEAN_CHILD_FILE,
	TEMPORARY_CROSSFILE_CONST_KIT_CLEAN_CHILD_PATH,
	TEMPORARY_CROSSFILE_CONST_KIT_CLEAN_CHILD_SOURCE,
	TEMPORARY_CROSSFILE_CONST_KIT_CLEAN_DRAWER_FILE,
	TEMPORARY_CROSSFILE_CONST_KIT_CLEAN_DRAWER_PATH,
	TEMPORARY_CROSSFILE_CONST_KIT_CLEAN_DRAWER_SOURCE,
	TEMPORARY_CROSSFILE_DEFAULT_KIT_CHILD_FILE,
	TEMPORARY_CROSSFILE_DEFAULT_KIT_CHILD_PATH,
	TEMPORARY_CROSSFILE_DEFAULT_KIT_CHILD_SOURCE,
	TEMPORARY_CROSSFILE_DEFAULT_KIT_CLEAN_CHILD_FILE,
	TEMPORARY_CROSSFILE_DEFAULT_KIT_CLEAN_CHILD_PATH,
	TEMPORARY_CROSSFILE_DEFAULT_KIT_CLEAN_CHILD_SOURCE,
	TEMPORARY_CROSSFILE_DEFAULT_KIT_CLEAN_DRAWER_FILE,
	TEMPORARY_CROSSFILE_DEFAULT_KIT_CLEAN_DRAWER_PATH,
	TEMPORARY_CROSSFILE_DEFAULT_KIT_CLEAN_DRAWER_SOURCE,
	TEMPORARY_CROSSFILE_DEFAULT_KIT_DRAWER_FILE,
	TEMPORARY_CROSSFILE_DEFAULT_KIT_DRAWER_PATH,
	TEMPORARY_CROSSFILE_DEFAULT_KIT_DRAWER_SOURCE,
	TEMPORARY_CROSSFILE_FORWARDED_KIT_CHILD_FILE,
	TEMPORARY_CROSSFILE_FORWARDED_KIT_CHILD_PATH,
	TEMPORARY_CROSSFILE_FORWARDED_KIT_CHILD_SOURCE,
	TEMPORARY_CROSSFILE_FORWARDED_KIT_CLEAN_CHILD_FILE,
	TEMPORARY_CROSSFILE_FORWARDED_KIT_CLEAN_CHILD_PATH,
	TEMPORARY_CROSSFILE_FORWARDED_KIT_CLEAN_CHILD_SOURCE,
	TEMPORARY_CROSSFILE_FORWARDED_KIT_CLEAN_DRAWER_FILE,
	TEMPORARY_CROSSFILE_FORWARDED_KIT_CLEAN_DRAWER_PATH,
	TEMPORARY_CROSSFILE_FORWARDED_KIT_CLEAN_DRAWER_SOURCE,
	TEMPORARY_CROSSFILE_FORWARDED_KIT_DRAWER_FILE,
	TEMPORARY_CROSSFILE_FORWARDED_KIT_DRAWER_PATH,
	TEMPORARY_CROSSFILE_FORWARDED_KIT_DRAWER_SOURCE,
	TEMPORARY_GETTER_KIT_CLEAN_DRAWER_FILE,
	TEMPORARY_GETTER_KIT_CLEAN_DRAWER_PATH,
	TEMPORARY_GETTER_KIT_CLEAN_DRAWER_SOURCE,
	TEMPORARY_GETTER_KIT_DRAWER_FILE,
	TEMPORARY_GETTER_KIT_DRAWER_PATH,
	TEMPORARY_GETTER_KIT_DRAWER_SOURCE,
	TEMPORARY_HELPER_MUTATED_ARRAY_KIT_DRAWER_FILE,
	TEMPORARY_HELPER_MUTATED_ARRAY_KIT_DRAWER_PATH,
	TEMPORARY_HELPER_MUTATED_ARRAY_KIT_DRAWER_SOURCE,
	TEMPORARY_HELPER_OTHER_ARRAY_KIT_DRAWER_FILE,
	TEMPORARY_HELPER_OTHER_ARRAY_KIT_DRAWER_PATH,
	TEMPORARY_HELPER_OTHER_ARRAY_KIT_DRAWER_SOURCE,
	TEMPORARY_MEMBER_OF_PARAMETER_FILE,
	TEMPORARY_MEMBER_OF_PARAMETER_PATH,
	TEMPORARY_MEMBER_OF_PARAMETER_SOURCE,
	TEMPORARY_METHOD_KIT_DRAWER_FILE,
	TEMPORARY_METHOD_KIT_DRAWER_PATH,
	TEMPORARY_METHOD_KIT_DRAWER_SOURCE,
	TEMPORARY_MUTATED_ARRAY_KIT_DRAWER_FILE,
	TEMPORARY_MUTATED_ARRAY_KIT_DRAWER_PATH,
	TEMPORARY_MUTATED_ARRAY_KIT_DRAWER_SOURCE,
	TEMPORARY_NS_BARREL_CALL_SITE_FILE,
	TEMPORARY_NS_BARREL_CALL_SITE_PATH,
	TEMPORARY_NS_BARREL_CALL_SITE_SOURCE,
	TEMPORARY_NS_BARREL_PATH,
	TEMPORARY_NS_BARREL_SOURCE,
	TEMPORARY_SETTER_GETTER_KIT_DRAWER_FILE,
	TEMPORARY_SETTER_GETTER_KIT_DRAWER_PATH,
	TEMPORARY_SETTER_GETTER_KIT_DRAWER_SOURCE,
	fixturePath,
	fixtureRel,
	getScanProject,
	resolveDrawerTagName,
	registerDrawerGuardLifecycle,
	scanDrawerSurfaces,
} from './__tests__/drawer-form-guard-support';
import type { DrawerTagNameResult } from './__tests__/drawer-form-guard-support';

registerDrawerGuardLifecycle();

describe('drawer surface flex chain guard (#990)', () => {
	test('a cross-file const-kit pair whose kit holds only local components produces no drawer noise', () => {
		// The BLOCKER 1 control: the SAME `const kit` spelling, but every
		// property is a real local component. The value-side walk resolves
		// them as definite non-references, so no drawer export flows across
		// the module graph and the pair stays out of the inventory — the
		// identifier follow must not have widened the anchor into
		// anything-object-shaped.
		writeFileSync(
			TEMPORARY_CROSSFILE_CONST_KIT_CLEAN_CHILD_PATH,
			TEMPORARY_CROSSFILE_CONST_KIT_CLEAN_CHILD_SOURCE,
		);
		writeFileSync(
			TEMPORARY_CROSSFILE_CONST_KIT_CLEAN_DRAWER_PATH,
			TEMPORARY_CROSSFILE_CONST_KIT_CLEAN_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_CONST_KIT_CLEAN_CHILD_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_CONST_KIT_CLEAN_CHILD_FILE),
			);
			expect(scan.discovered).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_CONST_KIT_CLEAN_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_CONST_KIT_CLEAN_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CROSSFILE_CONST_KIT_CLEAN_CHILD_PATH);
			unlinkSync(TEMPORARY_CROSSFILE_CONST_KIT_CLEAN_DRAWER_PATH);
		}
	});

	test('a drawer whose kit is forwarded through a component parameter is discovered and rejected', () => {
		// Round 28's BLOCKER 2, verbatim: `({ kit, methods }) =>
		// <CrossFileForwardedKitDrawer kit={kit} />` forwards the parameter
		// onward. The parameter was classified as a definite local value, so
		// the forwarder-to-child edge was lost — the parent-to-forwarder edge
		// alone cannot reach the child, and both files fell through the
		// silent gate. A parameter's value comes from call sites: the probe
		// answers UNRESOLVED, the forwarder (anchored by the inline drawer
		// exports at its call site) is that unresolved edge's anchor, and
		// the child surfaces as UNVERIFIABLE — both files redden.
		writeFileSync(
			TEMPORARY_CROSSFILE_FORWARDED_KIT_CHILD_PATH,
			TEMPORARY_CROSSFILE_FORWARDED_KIT_CHILD_SOURCE,
		);
		writeFileSync(
			TEMPORARY_CROSSFILE_FORWARDED_KIT_DRAWER_PATH,
			TEMPORARY_CROSSFILE_FORWARDED_KIT_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_FORWARDED_KIT_CHILD_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_FORWARDED_KIT_CHILD_FILE),
			);
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_FORWARDED_KIT_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_FORWARDED_KIT_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CROSSFILE_FORWARDED_KIT_CHILD_PATH);
			unlinkSync(TEMPORARY_CROSSFILE_FORWARDED_KIT_DRAWER_PATH);
		}
	});

	test('a cross-file forwarded-kit pair whose call site passes only local components produces no drawer noise', () => {
		// The BLOCKER 2 control: the forwarder still forwards a parameter
		// (an UNRESOLVED edge either way), but the call site passes only real
		// local components — the forwarder is never anchored, so the child's
		// opaque tags carry no drawer signal and the pair stays out of the
		// inventory. An unresolved edge from an UNANCHORED passer is the
		// ordinary parameter-forwarding shape and must not redden.
		writeFileSync(
			TEMPORARY_CROSSFILE_FORWARDED_KIT_CLEAN_CHILD_PATH,
			TEMPORARY_CROSSFILE_FORWARDED_KIT_CLEAN_CHILD_SOURCE,
		);
		writeFileSync(
			TEMPORARY_CROSSFILE_FORWARDED_KIT_CLEAN_DRAWER_PATH,
			TEMPORARY_CROSSFILE_FORWARDED_KIT_CLEAN_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_FORWARDED_KIT_CLEAN_CHILD_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_FORWARDED_KIT_CLEAN_CHILD_FILE),
			);
			expect(scan.discovered).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_FORWARDED_KIT_CLEAN_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_FORWARDED_KIT_CLEAN_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CROSSFILE_FORWARDED_KIT_CLEAN_CHILD_PATH);
			unlinkSync(TEMPORARY_CROSSFILE_FORWARDED_KIT_CLEAN_DRAWER_PATH);
		}
	});

	test('a drawer whose opaque child is default-imported is discovered and both files are rejected', () => {
		// Round 28's BLOCKER 3, verbatim: the child does `export default
		// CrossFileDefaultKitDrawer;` and the parent imports it default-style.
		// The import loop in resolveComponentDefinition read only NAMED
		// imports, so the default-imported tag never resolved to its
		// definition — no edge, and both files fell through the silent gate
		// while the child rendered the exact broken chain. The default import
		// must resolve through the same module machinery (including the
		// `export default <local binding>` indirection) so the pair surfaces
		// and both files redden.
		writeFileSync(
			TEMPORARY_CROSSFILE_DEFAULT_KIT_CHILD_PATH,
			TEMPORARY_CROSSFILE_DEFAULT_KIT_CHILD_SOURCE,
		);
		writeFileSync(
			TEMPORARY_CROSSFILE_DEFAULT_KIT_DRAWER_PATH,
			TEMPORARY_CROSSFILE_DEFAULT_KIT_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_DEFAULT_KIT_CHILD_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_DEFAULT_KIT_CHILD_FILE),
			);
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_DEFAULT_KIT_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_DEFAULT_KIT_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CROSSFILE_DEFAULT_KIT_CHILD_PATH);
			unlinkSync(TEMPORARY_CROSSFILE_DEFAULT_KIT_DRAWER_PATH);
		}
	});

	test('a cross-file default-import pair whose parent passes only local components produces no drawer noise', () => {
		// The BLOCKER 3 control: the SAME default-export/default-import
		// arrangement, but only real local components flow across the module
		// graph. The default import resolves (the definition is reachable),
		// the edge classifies as a definite non-reference, and the pair stays
		// out of the inventory.
		writeFileSync(
			TEMPORARY_CROSSFILE_DEFAULT_KIT_CLEAN_CHILD_PATH,
			TEMPORARY_CROSSFILE_DEFAULT_KIT_CLEAN_CHILD_SOURCE,
		);
		writeFileSync(
			TEMPORARY_CROSSFILE_DEFAULT_KIT_CLEAN_DRAWER_PATH,
			TEMPORARY_CROSSFILE_DEFAULT_KIT_CLEAN_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_DEFAULT_KIT_CLEAN_CHILD_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_DEFAULT_KIT_CLEAN_CHILD_FILE),
			);
			expect(scan.discovered).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_DEFAULT_KIT_CLEAN_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_DEFAULT_KIT_CLEAN_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CROSSFILE_DEFAULT_KIT_CLEAN_CHILD_PATH);
			unlinkSync(TEMPORARY_CROSSFILE_DEFAULT_KIT_CLEAN_DRAWER_PATH);
		}
	});

	test('an accessor pair with the setter declared first resolves through the getter and is rejected', () => {
		// Round 24's BLOCKER 2a, verbatim: `getProperty(memberName)` returns
		// whichever accessor is declared FIRST, so the setter-first pair was
		// read as a setter-only member ("value is undefined") and the #990 div
		// between the surface and the form shipped green — while property
		// access INVOKES the getter and returns the real drawer export.
		writeFileSync(
			TEMPORARY_SETTER_GETTER_KIT_DRAWER_PATH,
			TEMPORARY_SETTER_GETTER_KIT_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_SETTER_GETTER_KIT_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_SETTER_GETTER_KIT_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_SETTER_GETTER_KIT_DRAWER_PATH);
		}
	});

	test('a method-valued dotted member whose body renders the real drawer is rejected, not read as a local function', () => {
		// Round 24's BLOCKER 2b, verbatim: `Surface(props) { return
		// createElement(DrawerContent, props); }` used as `<kit.Surface>` is
		// INVOKED and renders the real drawer. A method declaration is not
		// evidence of absence the way a plain function reference is — the
		// single-return body resolves to the export and the #990 div reddens.
		writeFileSync(
			TEMPORARY_METHOD_KIT_DRAWER_PATH,
			TEMPORARY_METHOD_KIT_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_METHOD_KIT_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_METHOD_KIT_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_METHOD_KIT_DRAWER_PATH);
		}
	});

	test('a traced array literal that is later mutated is unverifiable and rejected', () => {
		// Round 24's BLOCKER 3, verbatim: `const kits: DrawerKit[] =
		// [LocalKit]; kits.push(DrawerKit);` then `kits.map((kit) => ...)`. The
		// literal initializer is only the array's FIRST value; the walk used to
		// classify it as "definitely not a drawer" because the traced elements
		// were all local, while the pushed element — the real drawer kit — is
		// what the callback actually sees. The mutation must make the array
		// UNVERIFIABLE, never a definite non-drawer.
		writeFileSync(
			TEMPORARY_MUTATED_ARRAY_KIT_DRAWER_PATH,
			TEMPORARY_MUTATED_ARRAY_KIT_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_MUTATED_ARRAY_KIT_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_MUTATED_ARRAY_KIT_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_MUTATED_ARRAY_KIT_DRAWER_PATH);
		}
	});

	test('a traced array literal mutated through a second alias is unverifiable and rejected', () => {
		// Round 26's BLOCKER 3, verbatim: `const alias = kits; alias.push(
		// DrawerKit);` then `kits.map((kit) => ...)`. The mutation scan matched
		// only writes whose receiver TEXT was the traced binding's name, so the
		// write through `alias` was invisible — the callback was classified from
		// the old local-only literal, every member read definite NOT_DRAWER, and
		// the appended real drawer kit disappeared. The receiver must be
		// resolved through the value side to the array's literal identity, not
		// its spelling, so an alias write is caught and the array is
		// UNVERIFIABLE.
		writeFileSync(
			TEMPORARY_ALIASED_MUTATED_ARRAY_KIT_DRAWER_PATH,
			TEMPORARY_ALIASED_MUTATED_ARRAY_KIT_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_ALIASED_MUTATED_ARRAY_KIT_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_ALIASED_MUTATED_ARRAY_KIT_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_ALIASED_MUTATED_ARRAY_KIT_DRAWER_PATH);
		}
	});

	test('a traced array literal mutated through a helper parameter is unverifiable and rejected', () => {
		// Round 28's BLOCKER 4, verbatim: `appendDrawerKit(alias)` where the
		// helper's body pushes the real drawer kit. The round-26 receiver
		// resolution only followed receivers with a readable value side; a
		// helper PARAMETER has no initializer, so the write inside the helper
		// was invisible and the array was classified from its old local-only
		// literal — every member definite NOT_DRAWER, the appended real kit
		// gone. Passing the array into a call is exactly where the guard
		// cannot see the writes: the literal is unsafe to classify and the
		// file becomes UNVERIFIABLE.
		writeFileSync(
			TEMPORARY_HELPER_MUTATED_ARRAY_KIT_DRAWER_PATH,
			TEMPORARY_HELPER_MUTATED_ARRAY_KIT_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_HELPER_MUTATED_ARRAY_KIT_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_HELPER_MUTATED_ARRAY_KIT_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_HELPER_MUTATED_ARRAY_KIT_DRAWER_PATH);
		}
	});

	test('a helper that receives a different array leaves the traced array trustworthy', () => {
		// The BLOCKER 4 control: the traced `kits` array never escapes into
		// the helper — only `other` does — so its literal stays trustworthy,
		// the members resolve to the REAL drawer exports, and the broken
		// chain is discovered and rejected for its own structural reason.
		// The escape rule must be about the traced array's literal identity,
		// not about the mere existence of a helper call.
		writeFileSync(
			TEMPORARY_HELPER_OTHER_ARRAY_KIT_DRAWER_PATH,
			TEMPORARY_HELPER_OTHER_ARRAY_KIT_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_HELPER_OTHER_ARRAY_KIT_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_HELPER_OTHER_ARRAY_KIT_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_HELPER_OTHER_ARRAY_KIT_DRAWER_PATH);
		}
	});

	test('a member-expression tag on a typed callback parameter over a traceable array resolves to its element, not an opaque signal', () => {
		// Round 19's BLOCKER 1 paired proof, verbatim shape: `<option.Icon
		// />` — a member of a TYPED `.map` callback parameter. Round 21's
		// MINOR 5: this fixture used to carry no drawer import, so it was
		// never DISCOVERED at all and this test could not fail even when the
		// classification it names was deliberately broken. The drawer import
		// + real anchor below make that classification load-bearing: `option`'s
		// iterable (`options`) is a traceable array literal, so round 21's
		// array walk resolves `option.Icon` to `IconOne` (null, a real local
		// component).
		//
		// Round 24's MINOR 5: the OLD fixture typed `option.Icon` as
		// `ComponentType` (external), so killing the array walk did NOT redden
		// this file — the untraced-Parameter fallback still returned null via
		// the external-type proof. The member type is now `typeof IconOne`
		// (repo-local), so the fallback is UNVERIFIABLE and the ROW BELOW is
		// the array walk's own: `option.Icon` resolving to null is the WALKED
		// element, not a fallback verdict. Killing the walk reddens this exact
		// assertion.
		writeFileSync(
			TEMPORARY_MEMBER_OF_PARAMETER_PATH,
			TEMPORARY_MEMBER_OF_PARAMETER_SOURCE,
		);

		try {
			const project = getScanProject();
			const sourceFile = project.getSourceFile(
				fixturePath(TEMPORARY_MEMBER_OF_PARAMETER_FILE),
			);
			if (!sourceFile) {
				throw new Error(
					`member-of-parameter fixture not loaded: ${TEMPORARY_MEMBER_OF_PARAMETER_FILE}`,
				);
			}
			const reassignedNamesByFile = new Map<string, Set<string>>();
			const resolvedByTagText = new Map<string, DrawerTagNameResult>();
			for (const node of [
				...sourceFile.getDescendantsOfKind(SyntaxKind.JsxOpeningElement),
				...sourceFile.getDescendantsOfKind(SyntaxKind.JsxSelfClosingElement),
			]) {
				resolvedByTagText.set(
					node.getTagNameNode().getText(),
					resolveDrawerTagName(
						node.getTagNameNode(),
						project,
						reassignedNamesByFile,
					),
				);
			}
			// The array walk resolves `<option.Icon>` to `IconOne` — a real
			// local component, i.e. null, NOT an opaque/unverifiable signal and
			// NOT a drawer export. Killing the walk makes this UNVERIFIABLE.
			expect(resolvedByTagText.get('option.Icon')).toBe(null);

			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_MEMBER_OF_PARAMETER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_MEMBER_OF_PARAMETER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_MEMBER_OF_PARAMETER_PATH);
		}
	});

	test('a drawer whose parts resolve through a typed array literal accessed via a .map callback parameter is discovered and rejected', () => {
		// Round 21's BLOCKER 1, verbatim: `const kits: DrawerKit[] = [{
		// Surface: DrawerContent, ... }]` + `kits.map((kit) => <kit.Surface
		// />)`. Before the fix, EVERY member of a `.map` callback's element
		// parameter read "definitely not a drawer" regardless of what the
		// array actually held — no anchor and no UNVERIFIABLE signal, so the
		// #990 div between the surface and the form was invisible to
		// discovery. The array walk must resolve through to the real
		// exports.
		writeFileSync(
			TEMPORARY_ARRAY_KIT_DRAWER_PATH,
			TEMPORARY_ARRAY_KIT_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_ARRAY_KIT_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_ARRAY_KIT_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_ARRAY_KIT_DRAWER_PATH);
		}
	});

	test('the same typed array literal with a clean surface-to-form link stays green', () => {
		// The control for the array walk: only the walk's resolution keeps
		// this perfect drawer green (with no anchors at all, a fully green
		// suite is also possible — the walk itself is what must be tested).
		writeFileSync(
			TEMPORARY_ARRAY_KIT_CLEAN_DRAWER_PATH,
			TEMPORARY_ARRAY_KIT_CLEAN_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_ARRAY_KIT_CLEAN_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_ARRAY_KIT_CLEAN_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_ARRAY_KIT_CLEAN_DRAWER_PATH);
		}
	});

	test('a drawer whose parts resolve through object-literal getters is discovered and rejected', () => {
		// Round 21's BLOCKER 2, verbatim: `const kit = { get Surface() {
		// return DrawerContent; }, ... }`. Before the fix, GetAccessor was
		// grouped with methods/setters and read as "the member's value IS
		// the function" — but property access INVOKES a getter and returns
		// whatever it returns, so `kit.Surface` silently became "definitely
		// not a drawer" with the #990 div right behind it.
		writeFileSync(
			TEMPORARY_GETTER_KIT_DRAWER_PATH,
			TEMPORARY_GETTER_KIT_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_GETTER_KIT_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_GETTER_KIT_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_GETTER_KIT_DRAWER_PATH);
		}
	});

	test('the same object-literal getters with a clean surface-to-form link stay green', () => {
		// The control for the getter walk: only resolving what the getter
		// RETURNS (not reading it as a real local value) keeps this perfect
		// drawer green.
		writeFileSync(
			TEMPORARY_GETTER_KIT_CLEAN_DRAWER_PATH,
			TEMPORARY_GETTER_KIT_CLEAN_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_GETTER_KIT_CLEAN_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_GETTER_KIT_CLEAN_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_GETTER_KIT_CLEAN_DRAWER_PATH);
		}
	});

	test('a plain div between the surface and the form is still rejected at the exact position a display:contents wrapper is allowed', () => {
		// The broken control for round 21's IMPORTANT 4: an ordinary
		// `<div className="p-4">` at the same position a `display: contents`
		// wrapper occupies below. This must stay a violation — the fix must
		// not have widened the guard into accepting any wrapper.
		writeFileSync(
			TEMPORARY_CONTENTS_WRAPPER_BROKEN_PATH,
			TEMPORARY_CONTENTS_WRAPPER_BROKEN_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CONTENTS_WRAPPER_BROKEN_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CONTENTS_WRAPPER_BROKEN_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CONTENTS_WRAPPER_BROKEN_PATH);
		}
	});

	test('a display:contents wrapper between the surface and the form does not break the flex chain and stays green', () => {
		// Round 21's IMPORTANT 4: #990 forbids wrappers that BREAK the flex
		// chain, not every intermediate element. A `display: contents`
		// element generates no principal box, so its child participates
		// directly in the drawer's own formatting context — this is the
		// exact broken-control fixture above with only the class changed.
		writeFileSync(
			TEMPORARY_CONTENTS_WRAPPER_CLEAN_PATH,
			TEMPORARY_CONTENTS_WRAPPER_CLEAN_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CONTENTS_WRAPPER_CLEAN_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CONTENTS_WRAPPER_CLEAN_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CONTENTS_WRAPPER_CLEAN_PATH);
		}
	});

	test('a contents wrapper that restores a box above a breakpoint is not established boxless and is rejected', () => {
		// Round 24's IMPORTANT 5 paired proof: `className="contents
		// min-[1100px]:block"` still contains the `contents` token but becomes
		// a block at 1100px+, so it is NOT `display: contents` at every width
		// that matters. The old "contains the token" rule accepted it and the
		// #990 geometry restored above 1100px shipped green (all committed
		// browser samples are below that threshold). The fix must establish
		// `display: contents` actually wins — this wrapper is treated as a
		// real element and the broken chain reddens.
		writeFileSync(
			TEMPORARY_CONTENTS_BOX_RESTORING_PATH,
			TEMPORARY_CONTENTS_BOX_RESTORING_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CONTENTS_BOX_RESTORING_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CONTENTS_BOX_RESTORING_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CONTENTS_BOX_RESTORING_PATH);
		}
	});

	test('a contents wrapper that restores a box with a less common display utility is not established boxless and is rejected', () => {
		// Round 28's IMPORTANT 5, verbatim: the reviewer's mutation changed
		// `min-[1100px]:block` to `min-[1100px]:table-cell`. The recognizer's
		// hand-maintained display set omitted `table-cell` (and `list-item`),
		// so the wrapper was accepted as established boxless even though it
		// restores a real box above the breakpoint. The recognizer now works
		// from the SAME canonical display list as the @apply resolver —
		// everything except `contents` restores a box — so this wrapper is
		// treated as a real element and the broken chain reddens, without
		// reopening the `contents md:block` hole round 24 closed.
		writeFileSync(
			TEMPORARY_CONTENTS_BOX_RESTORING_TABLE_CELL_PATH,
			TEMPORARY_CONTENTS_BOX_RESTORING_TABLE_CELL_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CONTENTS_BOX_RESTORING_TABLE_CELL_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CONTENTS_BOX_RESTORING_TABLE_CELL_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CONTENTS_BOX_RESTORING_TABLE_CELL_PATH);
		}
	});

	test('a contents wrapper whose inline style restores a box is not established boxless and is rejected', () => {
		// Round 26's IMPORTANT 5, verbatim: the reviewer's mutation of the
		// clean round-21 fixture — `<div className="contents" style={{
		// display: 'block' }}>`. The inline style beats the class cascade, so
		// the wrapper generates a real `display: block` box and restores the
		// #990 break. The old guard accepted it on the FIRST evidence (the
		// class list) and never read the later style attribute; the winning
		// value must be established instead. A style that proves `contents`
		// stays boxless, a style that does not name display leaves the class
		// cascade in charge, and a style the guard cannot see (a dynamic
		// object) fails closed.
		writeFileSync(
			TEMPORARY_CONTENTS_STYLE_RESTORING_PATH,
			TEMPORARY_CONTENTS_STYLE_RESTORING_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CONTENTS_STYLE_RESTORING_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CONTENTS_STYLE_RESTORING_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CONTENTS_STYLE_RESTORING_PATH);
		}
	});

	test('a contents wrapper with a style that proves display: contents stays green', () => {
		// The legitimate half of IMPORTANT 5: the inline style wins the
		// cascade and PROVES boxlessness at every width — even though the
		// class list would be the only evidence the old guard consulted, the
		// style is the stronger proof and the clean chain must stay green.
		writeFileSync(
			TEMPORARY_CONTENTS_STYLE_CLEAN_PATH,
			TEMPORARY_CONTENTS_STYLE_CLEAN_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CONTENTS_STYLE_CLEAN_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CONTENTS_STYLE_CLEAN_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CONTENTS_STYLE_CLEAN_PATH);
		}
	});

	test('a contents wrapper whose inline style does not name display stays green', () => {
		// The non-geometry control: `style={{ padding: '1rem' }}` does not
		// override the display property, so the class cascade's `contents`
		// still wins. The winning-value rule must not redden a style that
		// never touches display.
		writeFileSync(
			TEMPORARY_CONTENTS_STYLE_NON_DISPLAY_PATH,
			TEMPORARY_CONTENTS_STYLE_NON_DISPLAY_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CONTENTS_STYLE_NON_DISPLAY_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CONTENTS_STYLE_NON_DISPLAY_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CONTENTS_STYLE_NON_DISPLAY_PATH);
		}
	});

	test('a contents wrapper with a style the guard cannot see fails closed and is rejected', () => {
		// The fail-closed control for IMPORTANT 5: `style={wrapperStyle}` is
		// not statically decidable, so the guard cannot establish that the
		// wrapper is boxless — the same "not established" rule that governs
		// computed class lists. It is treated as a real element and reddens.
		writeFileSync(
			TEMPORARY_CONTENTS_STYLE_UNDECIDABLE_PATH,
			TEMPORARY_CONTENTS_STYLE_UNDECIDABLE_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CONTENTS_STYLE_UNDECIDABLE_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CONTENTS_STYLE_UNDECIDABLE_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CONTENTS_STYLE_UNDECIDABLE_PATH);
		}
	});

	test('a contents wrapper whose inline style spread restores a box is not established boxless and is rejected', () => {
		// Round 28's IMPORTANT 7, verbatim: `style={{ display: 'contents',
		// ...wrapperStyle }}` with `wrapperStyle = { display: 'block' as
		// const }`. A later spread wins ordinary JavaScript object
		// construction, so the real winning display is `block` — but the
		// resolver found the direct `display: 'contents'` property and
		// declared the wrapper boxless. A spread can supply or override
		// `display`, so the winning value is not statically established and
		// the wrapper is treated as a real element: the broken chain
		// reddens. The direct `style={{ display: 'contents' }}` control
		// stays green (no spread, fully established).
		writeFileSync(
			TEMPORARY_CONTENTS_STYLE_SPREAD_RESTORING_PATH,
			TEMPORARY_CONTENTS_STYLE_SPREAD_RESTORING_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CONTENTS_STYLE_SPREAD_RESTORING_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CONTENTS_STYLE_SPREAD_RESTORING_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CONTENTS_STYLE_SPREAD_RESTORING_PATH);
		}
	});

	test('a member-expression part tag whose base is a named binding through an export * as barrel is discovered and rejected', () => {
		writeFileSync(TEMPORARY_NS_BARREL_PATH, TEMPORARY_NS_BARREL_SOURCE);
		writeFileSync(
			TEMPORARY_NS_BARREL_CALL_SITE_PATH,
			TEMPORARY_NS_BARREL_CALL_SITE_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_NS_BARREL_CALL_SITE_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_NS_BARREL_CALL_SITE_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_NS_BARREL_CALL_SITE_PATH);
			unlinkSync(TEMPORARY_NS_BARREL_PATH);
		}
	});
});
