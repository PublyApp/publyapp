/**
 * @vitest-environment jsdom
 *
 * Drawer surface flex chain guard (#990): part and form resolution through helpers, barrels and wrappers.
 * One slice of the former drawer-form.test.tsx; the scanner, fixtures and
 * helpers live in drawer-form-guard-support.ts.
 */
import { unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { SyntaxKind } from 'ts-morph';
import { describe, expect, test } from 'vitest';

import {
	FRONT_ROOT,
	TEMPORARY_BARREL_OPAQUE_DRAWER_FILE,
	TEMPORARY_BARREL_OPAQUE_DRAWER_PATH,
	TEMPORARY_BARREL_OPAQUE_DRAWER_SOURCE,
	TEMPORARY_CHILDREN_IN_FORM_FILE,
	TEMPORARY_CHILDREN_IN_FORM_PATH,
	TEMPORARY_CHILDREN_IN_FORM_SOURCE,
	TEMPORARY_CHILDREN_IN_SURFACE_ELEMENT_FILE,
	TEMPORARY_CHILDREN_IN_SURFACE_ELEMENT_PATH,
	TEMPORARY_CHILDREN_IN_SURFACE_ELEMENT_SOURCE,
	TEMPORARY_CROSSFILE_CONST_KIT_CHILD_FILE,
	TEMPORARY_CROSSFILE_CONST_KIT_CHILD_PATH,
	TEMPORARY_CROSSFILE_CONST_KIT_CHILD_SOURCE,
	TEMPORARY_CROSSFILE_CONST_KIT_DRAWER_FILE,
	TEMPORARY_CROSSFILE_CONST_KIT_DRAWER_PATH,
	TEMPORARY_CROSSFILE_CONST_KIT_DRAWER_SOURCE,
	TEMPORARY_CROSSFILE_KIT_CHILD_FILE,
	TEMPORARY_CROSSFILE_KIT_CHILD_PATH,
	TEMPORARY_CROSSFILE_KIT_CHILD_SOURCE,
	TEMPORARY_CROSSFILE_KIT_CLEAN_CHILD_FILE,
	TEMPORARY_CROSSFILE_KIT_CLEAN_CHILD_PATH,
	TEMPORARY_CROSSFILE_KIT_CLEAN_CHILD_SOURCE,
	TEMPORARY_CROSSFILE_KIT_CLEAN_DRAWER_FILE,
	TEMPORARY_CROSSFILE_KIT_CLEAN_DRAWER_PATH,
	TEMPORARY_CROSSFILE_KIT_CLEAN_DRAWER_SOURCE,
	TEMPORARY_CROSSFILE_KIT_DRAWER_FILE,
	TEMPORARY_CROSSFILE_KIT_DRAWER_PATH,
	TEMPORARY_CROSSFILE_KIT_DRAWER_SOURCE,
	TEMPORARY_DESTRUCTURED_DRAWER_FILE,
	TEMPORARY_DESTRUCTURED_DRAWER_PATH,
	TEMPORARY_DESTRUCTURED_DRAWER_SOURCE,
	TEMPORARY_DOTTED_KIT_CLEAN_DRAWER_FILE,
	TEMPORARY_DOTTED_KIT_CLEAN_DRAWER_PATH,
	TEMPORARY_DOTTED_KIT_CLEAN_DRAWER_SOURCE,
	TEMPORARY_DOTTED_KIT_DRAWER_FILE,
	TEMPORARY_DOTTED_KIT_DRAWER_PATH,
	TEMPORARY_DOTTED_KIT_DRAWER_SOURCE,
	TEMPORARY_EXTERNAL_TYPED_KIT_DRAWER_FILE,
	TEMPORARY_EXTERNAL_TYPED_KIT_DRAWER_PATH,
	TEMPORARY_EXTERNAL_TYPED_KIT_DRAWER_SOURCE,
	TEMPORARY_FAKE_SUSPENSE_DRAWER_FILE,
	TEMPORARY_FAKE_SUSPENSE_DRAWER_PATH,
	TEMPORARY_FAKE_SUSPENSE_DRAWER_SOURCE,
	TEMPORARY_NAMED_NONREACT_SUSPENSE_FILE,
	TEMPORARY_NAMED_NONREACT_SUSPENSE_PATH,
	TEMPORARY_NAMED_NONREACT_SUSPENSE_SOURCE,
	TEMPORARY_NONEXPORT_DRAWER_FILE,
	TEMPORARY_NONEXPORT_DRAWER_PATH,
	TEMPORARY_NONEXPORT_DRAWER_SOURCE,
	TEMPORARY_NONREACT_SUSPENSE_MODULE_PATH,
	TEMPORARY_NONREACT_SUSPENSE_MODULE_SOURCE,
	TEMPORARY_NS_MEMBER_NONREACT_SUSPENSE_FILE,
	TEMPORARY_NS_MEMBER_NONREACT_SUSPENSE_PATH,
	TEMPORARY_NS_MEMBER_NONREACT_SUSPENSE_SOURCE,
	TEMPORARY_PARAMETER_KIT_DRAWER_FILE,
	TEMPORARY_PARAMETER_KIT_DRAWER_PATH,
	TEMPORARY_PARAMETER_KIT_DRAWER_SOURCE,
	TEMPORARY_PROPSIG_CLEAN_DRAWER_FILE,
	TEMPORARY_PROPSIG_CLEAN_DRAWER_PATH,
	TEMPORARY_PROPSIG_CLEAN_DRAWER_SOURCE,
	TEMPORARY_PROPSIG_DRAWER_FILE,
	TEMPORARY_PROPSIG_DRAWER_PATH,
	TEMPORARY_PROPSIG_DRAWER_SOURCE,
	TEMPORARY_R18_BARREL_PATH,
	TEMPORARY_R18_BARREL_SOURCE,
	TEMPORARY_REACT_NS_SUSPENSE_FILE,
	TEMPORARY_REACT_NS_SUSPENSE_PATH,
	TEMPORARY_REACT_NS_SUSPENSE_SOURCE,
	TEMPORARY_SCOPE_CACHE_DRAWER_FILE,
	TEMPORARY_SCOPE_CACHE_DRAWER_PATH,
	TEMPORARY_SCOPE_CACHE_DRAWER_SOURCE,
	TEMPORARY_SHORTHAND_MAP_CLEAN_DRAWER_FILE,
	TEMPORARY_SHORTHAND_MAP_CLEAN_DRAWER_PATH,
	TEMPORARY_SHORTHAND_MAP_CLEAN_DRAWER_SOURCE,
	TEMPORARY_SHORTHAND_MAP_DRAWER_FILE,
	TEMPORARY_SHORTHAND_MAP_DRAWER_PATH,
	TEMPORARY_SHORTHAND_MAP_DRAWER_SOURCE,
	TEMPORARY_TYPE_ONLY_DRAWER_FILE,
	TEMPORARY_TYPE_ONLY_DRAWER_PATH,
	TEMPORARY_TYPE_ONLY_DRAWER_SOURCE,
	UNVERIFIABLE_TAG,
	drawerModuleExports,
	fixturePath,
	fixtureRel,
	getScanProject,
	resolveDrawerTagName,
	resolveJsxTagNames,
	registerDrawerGuardLifecycle,
	scanDrawerSurfaces,
} from './__tests__/drawer-form-guard-support';
import type { DrawerTagNameResult } from './__tests__/drawer-form-guard-support';

registerDrawerGuardLifecycle();

describe('drawer surface flex chain guard (#990)', () => {
	test('a children passthrough as a direct child of the form is unverifiable and reddens', () => {
		// The round-12 fail-loud boundary: parts arriving at runtime through
		// `{children}` cannot be checked, so the file must not be green. This
		// pins the direct-child bare-expression verdict (dropping it would
		// wave a children-fed drawer through unverified).
		writeFileSync(
			TEMPORARY_CHILDREN_IN_FORM_PATH,
			TEMPORARY_CHILDREN_IN_FORM_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CHILDREN_IN_FORM_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CHILDREN_IN_FORM_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CHILDREN_IN_FORM_PATH);
		}
	});

	test('a children passthrough inside an element of the anchored subtree is unverifiable and reddens', () => {
		// Same boundary one level down: the parts would land inside the div
		// at runtime, behind an element — unverifiable, not green.
		writeFileSync(
			TEMPORARY_CHILDREN_IN_SURFACE_ELEMENT_PATH,
			TEMPORARY_CHILDREN_IN_SURFACE_ELEMENT_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CHILDREN_IN_SURFACE_ELEMENT_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CHILDREN_IN_SURFACE_ELEMENT_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CHILDREN_IN_SURFACE_ELEMENT_PATH);
		}
	});

	test('a locally-declared Suspense that renders a layout box is a structural violation, not a nodeless wrapper', () => {
		writeFileSync(
			TEMPORARY_FAKE_SUSPENSE_DRAWER_PATH,
			TEMPORARY_FAKE_SUSPENSE_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_FAKE_SUSPENSE_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_FAKE_SUSPENSE_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_FAKE_SUSPENSE_DRAWER_PATH);
		}
	});

	test('a Suspense imported from a non-react module is a structural violation, not a nodeless wrapper', () => {
		// Round 11's MINOR 4: `getModuleSpecifierValue() === 'react'` was
		// unpinned and fail-open — a Suspense imported from ANY module passed
		// as nodeless, waving the layout box through. The walk additionally
		// resolves the imported Suspense and finds the box's div on the
		// part's chain, so the verdict holds even if the nodeless check is
		// deleted.
		writeFileSync(
			TEMPORARY_NONREACT_SUSPENSE_MODULE_PATH,
			TEMPORARY_NONREACT_SUSPENSE_MODULE_SOURCE,
		);
		writeFileSync(
			TEMPORARY_NAMED_NONREACT_SUSPENSE_PATH,
			TEMPORARY_NAMED_NONREACT_SUSPENSE_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_NAMED_NONREACT_SUSPENSE_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_NAMED_NONREACT_SUSPENSE_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_NAMED_NONREACT_SUSPENSE_PATH);
			unlinkSync(TEMPORARY_NONREACT_SUSPENSE_MODULE_PATH);
		}
	});

	test('a Suspense reached as a member of a non-react namespace import is a structural violation', () => {
		// Round 11's MINOR 4, member half: the `<Layout.Suspense>` branch
		// (`resolveNamespaceImport(...) === 'react'`) was unpinned and
		// fail-open too.
		writeFileSync(
			TEMPORARY_NONREACT_SUSPENSE_MODULE_PATH,
			TEMPORARY_NONREACT_SUSPENSE_MODULE_SOURCE,
		);
		writeFileSync(
			TEMPORARY_NS_MEMBER_NONREACT_SUSPENSE_PATH,
			TEMPORARY_NS_MEMBER_NONREACT_SUSPENSE_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_NS_MEMBER_NONREACT_SUSPENSE_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_NS_MEMBER_NONREACT_SUSPENSE_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_NS_MEMBER_NONREACT_SUSPENSE_PATH);
			unlinkSync(TEMPORARY_NONREACT_SUSPENSE_MODULE_PATH);
		}
	});

	test('a Suspense reached as a member of the react namespace stays transparent', () => {
		// The positive control for the member branch: `<React.Suspense>` IS
		// React's nodeless wrapper and must stay green — the round-11
		// mutations that waved EVERY member through are what these three
		// fixtures together pin.
		writeFileSync(
			TEMPORARY_REACT_NS_SUSPENSE_PATH,
			TEMPORARY_REACT_NS_SUSPENSE_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_REACT_NS_SUSPENSE_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_REACT_NS_SUSPENSE_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_REACT_NS_SUSPENSE_PATH);
		}
	});

	test('a name the drawer module does not export is not resolved as a drawer symbol', () => {
		// Round 9's MINOR 2, re-pinned for round 16: the symbol-graph entry
		// resolves a chain to the drawer module only for names the module
		// actually exports. The old pin drove the hand-rolled resolver
		// directly; that resolver is gone, so the pin is a fixture — the
		// unbound export is an alias with no target (UNVERIFIABLE/'other'),
		// the parts under it sit in that 'other' wrapper, and the file is
		// rejected rather than guessed. The export-LIST terminal itself is
		// pinned directly by the drawerModuleExports seam test below — round
		// 17's IMPORTANT 6 showed the fixture reddens regardless of what
		// the terminal returns, so the terminal's own behavior lives there.
		writeFileSync(
			TEMPORARY_NONEXPORT_DRAWER_PATH,
			TEMPORARY_NONEXPORT_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_NONEXPORT_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_NONEXPORT_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_NONEXPORT_DRAWER_PATH);
		}
	});

	test('the drawerModuleExports terminal admits exactly the names the drawer module exports', () => {
		// Round 17's IMPORTANT 6: the nonexport FIXTURE reddens through a
		// second mechanism (the unresolved import alias and the 'other'
		// wrapper), so replacing the whole export-list terminal with "every
		// name is exported" left every test green. This is the terminal's
		// direct seam: it dies when the export-list check dies, whatever
		// the fixtures do.
		const project = getScanProject();
		for (const exportedName of [
			'Drawer',
			'DrawerBody',
			'DrawerClose',
			'DrawerContent',
			'DrawerDescription',
			'DrawerFooter',
			'DrawerForm',
			'DrawerHeader',
			'DrawerTitle',
			'DrawerTrigger',
		]) {
			expect(drawerModuleExports(project, exportedName)).toBe(true);
		}
		expect(drawerModuleExports(project, 'NotADrawerExport')).toBe(false);
		expect(drawerModuleExports(project, 'DrawerFormExtra')).toBe(false);
	});

	test('a drawer whose parts resolve through a SHORTHAND object-literal component map is discovered and rejected', () => {
		// Round 17's BLOCKER 1, verbatim: `const Parts = { DrawerContent,
		// DrawerForm, DrawerBody, DrawerFooter }` — the property symbol only
		// carries the declaration, so the member value must come from the
		// checker's shorthand value symbol. Without that branch the four
		// members resolve null and the #990 div between the surface and the
		// form ships green. The scan-level assertions alone would stay green
		// through the UNVERIFIABLE terminal (round 19's MINOR 3: the named
		// branch never forced the red), so the resolved marker NAMES are
		// asserted directly — the test dies exactly when the shorthand
		// branch dies.
		writeFileSync(
			TEMPORARY_SHORTHAND_MAP_DRAWER_PATH,
			TEMPORARY_SHORTHAND_MAP_DRAWER_SOURCE,
		);

		try {
			const project = getScanProject();
			const sourceFile = project.getSourceFile(
				fixturePath(TEMPORARY_SHORTHAND_MAP_DRAWER_FILE),
			);
			if (!sourceFile) {
				throw new Error(
					`shorthand fixture not loaded: ${TEMPORARY_SHORTHAND_MAP_DRAWER_FILE}`,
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
			expect(resolvedByTagText.get('Parts.DrawerContent')).toBe(
				'DrawerContent',
			);
			expect(resolvedByTagText.get('Parts.DrawerForm')).toBe('DrawerForm');
			expect(resolvedByTagText.get('Parts.DrawerBody')).toBe('DrawerBody');
			expect(resolvedByTagText.get('Parts.DrawerFooter')).toBe('DrawerFooter');

			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_SHORTHAND_MAP_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_SHORTHAND_MAP_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_SHORTHAND_MAP_DRAWER_PATH);
		}
	});

	test('the same shorthand component map with a clean surface-to-form link stays green', () => {
		// The control for the shorthand branch: without it every member
		// resolves UNVERIFIABLE and this perfect drawer reddens — the
		// branch exists so the default red is not the only possible red.
		writeFileSync(
			TEMPORARY_SHORTHAND_MAP_CLEAN_DRAWER_PATH,
			TEMPORARY_SHORTHAND_MAP_CLEAN_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_SHORTHAND_MAP_CLEAN_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_SHORTHAND_MAP_CLEAN_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_SHORTHAND_MAP_CLEAN_DRAWER_PATH);
		}
	});

	test('tag resolution is keyed on the actual node: earlier same-named parameter tags do not silence a later drawer', () => {
		// Round 17's BLOCKER 2, verbatim: an earlier component whose props
		// are named `Surface`/`Form`/`Body`/`Footer` (parameters — definite
		// non-drawers) followed by the broken drawer built from IMPORTS
		// under those same local names. A text-keyed cache answers the
		// first `Surface` and applies it everywhere; per-node resolution
		// gives the later import-bound nodes their own verdicts and the
		// #990 div reddens.
		writeFileSync(
			TEMPORARY_SCOPE_CACHE_DRAWER_PATH,
			TEMPORARY_SCOPE_CACHE_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_SCOPE_CACHE_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_SCOPE_CACHE_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_SCOPE_CACHE_DRAWER_PATH);
		}
	});

	test('an opaque marker drawer whose namespace import comes through an export * barrel is discovered and rejected', () => {
		// Round 17's BLOCKER 3, verbatim: every marker is opaque
		// (`choose(Drawer.DrawerX)`) and the namespace import is a BARREL
		// (`export * from '~/components/ui/drawer'`) — how this repo
		// organises exports. The discriminator must resolve the barrel the
		// way the tag machinery does; the round-17 shape shipped green
		// because the namespace branch compared the resolved path to the
		// drawer module only.
		writeFileSync(TEMPORARY_R18_BARREL_PATH, TEMPORARY_R18_BARREL_SOURCE);
		writeFileSync(
			TEMPORARY_BARREL_OPAQUE_DRAWER_PATH,
			TEMPORARY_BARREL_OPAQUE_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_BARREL_OPAQUE_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_BARREL_OPAQUE_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_BARREL_OPAQUE_DRAWER_PATH);
			unlinkSync(TEMPORARY_R18_BARREL_PATH);
		}
	});

	test('a type-only namespace import of the drawer module is not a drawer signal', () => {
		// Round 17's IMPORTANT 4, verbatim: `import type * as DrawerTypes
		// from '~/components/ui/drawer'` next to an unrelated opaque
		// component. Type-only imports are not values — the file must stay
		// out of the inventory. Dropping the type-only skip makes the
		// opaque tag's unverifiable verdict pair with the drawer import and
		// this exact file reddens.
		writeFileSync(
			TEMPORARY_TYPE_ONLY_DRAWER_PATH,
			TEMPORARY_TYPE_ONLY_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).not.toContain(
				fixtureRel(TEMPORARY_TYPE_ONLY_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_TYPE_ONLY_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_TYPE_ONLY_DRAWER_PATH);
		}
	});

	test('a declaration shape the resolver does not handle reddens instead of passing', () => {
		// The round-18 default, pinned: a DESTRUCTURED binding is a
		// declaration kind (BindingElement) the resolver does not
		// enumerate, so today every marker is UNVERIFIABLE and this file —
		// carrying the exact #990 div between the surface and the form —
		// reddens through the default, not through any per-shape matcher.
		// The fixture does not depend on which shape is unhandled TODAY:
		// if a future round learns to resolve destructuring, the markers
		// become drawer symbols and the same file still reddens through the
		// walk. Only a fail-open terminal (unhandled means null) makes it
		// green.
		writeFileSync(
			TEMPORARY_DESTRUCTURED_DRAWER_PATH,
			TEMPORARY_DESTRUCTURED_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_DESTRUCTURED_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_DESTRUCTURED_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_DESTRUCTURED_DRAWER_PATH);
		}
	});

	test('a drawer whose parts resolve through a LOWERCASE dotted component map is discovered and rejected', () => {
		// Round 19's BLOCKER 1, verbatim: `const kit = { Surface:
		// DrawerContent, ... }` + `<kit.Surface>` — the intrinsic-element
		// cut read `/^[a-z]/` against the whole dotted text, so every
		// marker resolved to a definite null and the file was never even
		// discovered: the #990 div between the surface and the form ships
		// green. The fixture is UNANNOTATED so only the dotted-tag
		// resolution can discover it — the type-annotation escape is
		// round 19's BLOCKER 2's own fixture below.
		writeFileSync(
			TEMPORARY_DOTTED_KIT_DRAWER_PATH,
			TEMPORARY_DOTTED_KIT_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_DOTTED_KIT_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_DOTTED_KIT_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_DOTTED_KIT_DRAWER_PATH);
		}
	});

	test('the same lowercase dotted component map with a clean surface-to-form link stays green', () => {
		// The control for the dotted-kit shape: resolution must make the
		// file ANCHORED, and the clean arrangement must survive the walk —
		// the branch exists so the default red is not the only possible
		// red (killing the dotted-tag resolution makes every marker
		// unverifiable and this perfect drawer reddens).
		writeFileSync(
			TEMPORARY_DOTTED_KIT_CLEAN_DRAWER_PATH,
			TEMPORARY_DOTTED_KIT_CLEAN_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_DOTTED_KIT_CLEAN_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_DOTTED_KIT_CLEAN_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_DOTTED_KIT_CLEAN_DRAWER_PATH);
		}
	});

	test('a drawer whose parts resolve through a TYPE-ANNOTATED component map is discovered and rejected', () => {
		// Round 19's BLOCKER 2, verbatim: `const KIT: DrawerKit = {...}`
		// with the markers aliased through `const Surface = KIT.Surface;`.
		// The checker resolves the member to the TYPE's PropertySignature —
		// a kind round 18's allowlist read as "definitely not a drawer" —
		// so the initializer recursion never ran and the #990 div between
		// the surface and the form shipped green. The value-side walk must
		// reach the annotated object literal's own property.
		writeFileSync(
			TEMPORARY_PROPSIG_DRAWER_PATH,
			TEMPORARY_PROPSIG_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_PROPSIG_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_PROPSIG_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_PROPSIG_DRAWER_PATH);
		}
	});

	test('the same type-annotated component map with a clean surface-to-form link stays green', () => {
		// The control for the value-side walk: only the walk's resolution
		// keeps this perfect drawer green. Restore the round-19 allowlist
		// (type-side member means null) and the file loses its anchors; cut
		// the walk but keep the fail-closed terminal (type-side member
		// means UNVERIFIABLE) and the unverifiable markers redden it —
		// either way this exact file dies.
		writeFileSync(
			TEMPORARY_PROPSIG_CLEAN_DRAWER_PATH,
			TEMPORARY_PROPSIG_CLEAN_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_PROPSIG_CLEAN_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_PROPSIG_CLEAN_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_PROPSIG_CLEAN_DRAWER_PATH);
		}
	});

	test('a drawer whose four parts are passed into a child component as a prop is discovered and rejected', () => {
		// Round 24's BLOCKER 1, verbatim: the drawer exports flow into a
		// PARAMETER (`kit={{ Surface: DrawerContent, ... }}`) and the child
		// authors the broken #990 chain through `<kit.Surface>` etc. The
		// resolver cannot trace `kit` to a value side, so the member value is
		// not proved — the old fallback read "a parameter is definitely not a
		// drawer" and the break shipped green. Round 24 makes the untraceable
		// Parameter member UNVERIFIABLE (the member type `typeof DrawerContent`
		// is repo-local, so the type-based NOT_DRAWER proof does not apply), so
		// the file is discovered and reddens.
		writeFileSync(
			TEMPORARY_PARAMETER_KIT_DRAWER_PATH,
			TEMPORARY_PARAMETER_KIT_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_PARAMETER_KIT_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_PARAMETER_KIT_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_PARAMETER_KIT_DRAWER_PATH);
		}
	});

	test('a drawer whose four parts are passed through a structurally-typed FC<any> member is discovered and rejected', () => {
		// Round 26's BLOCKER 1, verbatim: the kit members are typed with React's
		// external `FC<any>`, so the member's DECLARED TYPE is external even
		// though the runtime value is the repo-local drawer export. TypeScript
		// member types are structural, not nominal — a repo-local DrawerContent
		// can legally inhabit `FC<any>` — so the type-shaped disproof (round 24's
		// `isMemberTypeProvablyExternal`) is not an identity proof and shipped
		// this exact #990 break green with typecheck clean. The disproof must be
		// about the VALUE's symbol: a parameter member with no traceable value
		// side is UNVERIFIABLE, whatever its declared type says. This fixture
		// imports the drawer module and passes the real exports into the kit, so
		// the unverifiable markers make it discovered and reddened.
		writeFileSync(
			TEMPORARY_EXTERNAL_TYPED_KIT_DRAWER_PATH,
			TEMPORARY_EXTERNAL_TYPED_KIT_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_EXTERNAL_TYPED_KIT_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_EXTERNAL_TYPED_KIT_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_EXTERNAL_TYPED_KIT_DRAWER_PATH);
		}
	});

	test('the shipped app-shell and icon-color-picker member tags resolve through the documented allowance, not a type-shaped disproof', () => {
		// Round 26's BLOCKER 1 paired proof — the legitimate case stays green:
		// `app-shell.tsx`'s `item.Icon` and `icon-color-picker.tsx`'s
		// `option.Icon` are members of genuine untraceable parameters, so they
		// now resolve UNVERIFIABLE by the value rule; they are kept out of the
		// inventory ONLY by the explicit, narrow, value-level allowance in
		// NON_DRAWER_PARAMETER_MEMBER_ALLOWANCES (which names the file, the
		// member, and the value-level reason — the icons come from @tabler/
		// icons-react, never from the drawer module). Resolve the real tags and
		// assert they are definite nulls, and assert neither file surfaces in
		// the scan.
		const project = getScanProject();
		const reassignedNamesByFile = new Map<string, Set<string>>();
		const appShell = project.getSourceFile(
			path.join(FRONT_ROOT, 'src/components/app-shell/app-shell.tsx'),
		);
		expect(appShell).toBeDefined();
		const resolvedByRelPath = new Map<string, DrawerTagNameResult>();
		for (const [text, result] of resolveJsxTagNames(
			appShell,
			project,
			reassignedNamesByFile,
			() => true,
		)) {
			if (!resolvedByRelPath.has(text)) {
				resolvedByRelPath.set(text, result);
			}
		}
		expect(resolvedByRelPath.get('DrawerContent')).toBe('DrawerContent');
		expect(resolvedByRelPath.get('Icon')).toBe(null);

		const colorPicker = project.getSourceFile(
			path.join(FRONT_ROOT, 'src/components/ui/icon-color-picker.tsx'),
		);
		expect(colorPicker).toBeDefined();
		const optionIcons = resolveJsxTagNames(
			colorPicker,
			project,
			reassignedNamesByFile,
			(text) => text === 'option.Icon',
		);
		expect(optionIcons.length).toBeGreaterThan(0);
		expect(optionIcons.map(([, result]) => result)).toEqual(
			optionIcons.map(() => null),
		);

		const scan = scanDrawerSurfaces();
		expect(scan.discovered).toContain('src/components/app-shell/app-shell.tsx');
		expect(scan.violations).not.toContain(
			'src/components/app-shell/app-shell.tsx',
		);
		expect(scan.discovered).not.toContain(
			'src/components/ui/icon-color-picker.tsx',
		);
		expect(scan.violations).not.toContain(
			'src/components/ui/icon-color-picker.tsx',
		);
	});

	test('a drawer whose opaque kit tags and drawer imports are split across two files is discovered and both files are rejected', () => {
		// Round 26's BLOCKER 2, verbatim: the ordinary components-as-props SPLIT
		// — the child authors `<kit.Surface>` etc. with NO drawer import, the
		// parent imports the four drawer exports and passes them into the child.
		// Round 15's discriminator required the opaque tags and the imports in
		// the SAME file, so both files dropped out of discovery and the #990
		// break shipped green. Discovery must reason across the module graph:
		// the child is a candidate (unresolved drawer-shaped tags) regardless of
		// where the imports live, and the parent is the anchor (it passes drawer
		// exports into another component). Both files fail closed — discovered
		// AND reddened.
		writeFileSync(
			TEMPORARY_CROSSFILE_KIT_CHILD_PATH,
			TEMPORARY_CROSSFILE_KIT_CHILD_SOURCE,
		);
		writeFileSync(
			TEMPORARY_CROSSFILE_KIT_DRAWER_PATH,
			TEMPORARY_CROSSFILE_KIT_DRAWER_SOURCE,
		);

		try {
			const project = getScanProject();
			const reassignedNamesByFile = new Map<string, Set<string>>();
			const child = project.getSourceFile(
				fixturePath(TEMPORARY_CROSSFILE_KIT_CHILD_FILE),
			);
			expect(child).toBeDefined();
			const kitTags = resolveJsxTagNames(
				child,
				project,
				reassignedNamesByFile,
				(text) => text.startsWith('kit.'),
			);
			expect(kitTags.length).toBeGreaterThan(0);
			expect(kitTags.map(([, result]) => result)).toEqual(
				kitTags.map(() => UNVERIFIABLE_TAG),
			);

			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_KIT_CHILD_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_KIT_CHILD_FILE),
			);
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_KIT_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_KIT_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CROSSFILE_KIT_CHILD_PATH);
			unlinkSync(TEMPORARY_CROSSFILE_KIT_DRAWER_PATH);
		}
	});

	test('a cross-file pair whose parent passes only local components produces no drawer noise', () => {
		// The control for BLOCKER 2: the pair rule must not redden a split where
		// the parent passes only real LOCAL components into the child. The child
		// still authors `kit.*` tags on an untraceable parameter (UNVERIFIABLE
		// under the fail-closed rule), but its tags carry no drawer signal: the
		// parent is not a drawer passer (none of its prop values resolve to a
		// drawer export), so the child is never anchored and neither file is
		// discovered. A reader who expects the anchor to be anything-drawer-
		// shaped would redden this exact pair — the anchor must be a REAL drawer
		// export flowing across the module graph, not a coincidence of shapes.
		writeFileSync(
			TEMPORARY_CROSSFILE_KIT_CLEAN_CHILD_PATH,
			TEMPORARY_CROSSFILE_KIT_CLEAN_CHILD_SOURCE,
		);
		writeFileSync(
			TEMPORARY_CROSSFILE_KIT_CLEAN_DRAWER_PATH,
			TEMPORARY_CROSSFILE_KIT_CLEAN_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_KIT_CLEAN_CHILD_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_KIT_CLEAN_CHILD_FILE),
			);
			expect(scan.discovered).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_KIT_CLEAN_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_KIT_CLEAN_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CROSSFILE_KIT_CLEAN_CHILD_PATH);
			unlinkSync(TEMPORARY_CROSSFILE_KIT_CLEAN_DRAWER_PATH);
		}
	});

	test('a drawer whose kit is built as a const object and passed by reference is discovered and rejected', () => {
		// Round 28's BLOCKER 1, verbatim: `const kit = { Surface:
		// DrawerContent, ... }; <CrossFileConstKitDrawer kit={kit} />`. The
		// anchor probe used to read only INLINE prop values — an identifier
		// resolved to a definite local value (the object literal is never
		// the drawer module's symbol, which is true but beside the point),
		// so the edge from the parent to the opaque child disappeared and
		// the gate silently dropped both files while the child rendered the
		// exact broken chain. The probe must follow the binding's VALUE
		// SIDE — the object literal — and classify its properties like the
		// inline form: the pair surfaces and both files redden.
		writeFileSync(
			TEMPORARY_CROSSFILE_CONST_KIT_CHILD_PATH,
			TEMPORARY_CROSSFILE_CONST_KIT_CHILD_SOURCE,
		);
		writeFileSync(
			TEMPORARY_CROSSFILE_CONST_KIT_DRAWER_PATH,
			TEMPORARY_CROSSFILE_CONST_KIT_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_CONST_KIT_CHILD_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_CONST_KIT_CHILD_FILE),
			);
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_CONST_KIT_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_CONST_KIT_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CROSSFILE_CONST_KIT_CHILD_PATH);
			unlinkSync(TEMPORARY_CROSSFILE_CONST_KIT_DRAWER_PATH);
		}
	});
});
