/**
 * @vitest-environment jsdom
 *
 * Drawer surface flex chain guard (#990): identity aliases, conditionals, shims and opaque markers.
 * One slice of the former drawer-form.test.tsx; the scanner, fixtures and
 * helpers live in drawer-form-guard-support.ts.
 */
import { unlinkSync, writeFileSync } from 'node:fs';

import { describe, expect, test } from 'vitest';

import {
	TEMPORARY_ALIASED_CHAIN_DRAWER_FILE,
	TEMPORARY_ALIASED_CHAIN_DRAWER_PATH,
	TEMPORARY_ALIASED_CHAIN_DRAWER_SOURCE,
	TEMPORARY_ALIASED_ENTIRE_CLEAN_DRAWER_FILE,
	TEMPORARY_ALIASED_ENTIRE_CLEAN_DRAWER_PATH,
	TEMPORARY_ALIASED_ENTIRE_CLEAN_DRAWER_SOURCE,
	TEMPORARY_ALIASED_ENTIRE_DRAWER_FILE,
	TEMPORARY_ALIASED_ENTIRE_DRAWER_PATH,
	TEMPORARY_ALIASED_ENTIRE_DRAWER_SOURCE,
	TEMPORARY_CONDITIONAL_MIXED_FORM_DRAWER_FILE,
	TEMPORARY_CONDITIONAL_MIXED_FORM_DRAWER_PATH,
	TEMPORARY_CONDITIONAL_MIXED_FORM_DRAWER_SOURCE,
	TEMPORARY_CONDITIONAL_SAME_SYMBOL_CLEAN_DRAWER_FILE,
	TEMPORARY_CONDITIONAL_SAME_SYMBOL_CLEAN_DRAWER_PATH,
	TEMPORARY_CONDITIONAL_SAME_SYMBOL_CLEAN_DRAWER_SOURCE,
	TEMPORARY_CONDITIONAL_SAME_SYMBOL_DRAWER_FILE,
	TEMPORARY_CONDITIONAL_SAME_SYMBOL_DRAWER_PATH,
	TEMPORARY_CONDITIONAL_SAME_SYMBOL_DRAWER_SOURCE,
	TEMPORARY_CONDITIONED_NESTED_RETURN_DRAWER_FILE,
	TEMPORARY_CONDITIONED_NESTED_RETURN_DRAWER_PATH,
	TEMPORARY_CONDITIONED_NESTED_RETURN_DRAWER_SOURCE,
	TEMPORARY_CONDITIONED_NESTED_RETURN_PARTS_PATH,
	TEMPORARY_CONDITIONED_NESTED_RETURN_PARTS_SOURCE,
	TEMPORARY_CROSSFILE_CLEAN_SECTIONS_CALL_SITE_FILE,
	TEMPORARY_CROSSFILE_CLEAN_SECTIONS_CALL_SITE_PATH,
	TEMPORARY_CROSSFILE_CLEAN_SECTIONS_CALL_SITE_SOURCE,
	TEMPORARY_CROSSFILE_CLEAN_SECTIONS_FILE,
	TEMPORARY_CROSSFILE_CLEAN_SECTIONS_PATH,
	TEMPORARY_CROSSFILE_CLEAN_SECTIONS_SOURCE,
	TEMPORARY_CROSSFILE_DIV_IN_HELPER_CALL_SITE_FILE,
	TEMPORARY_CROSSFILE_DIV_IN_HELPER_CALL_SITE_PATH,
	TEMPORARY_CROSSFILE_DIV_IN_HELPER_CALL_SITE_SOURCE,
	TEMPORARY_CROSSFILE_DIV_IN_HELPER_FILE,
	TEMPORARY_CROSSFILE_DIV_IN_HELPER_PATH,
	TEMPORARY_CROSSFILE_DIV_IN_HELPER_SOURCE,
	TEMPORARY_EARLY_RETURN_CLEAN_DRAWER_FILE,
	TEMPORARY_EARLY_RETURN_CLEAN_DRAWER_PATH,
	TEMPORARY_EARLY_RETURN_CLEAN_DRAWER_SOURCE,
	TEMPORARY_EARLY_RETURN_PARTS_PATH,
	TEMPORARY_EARLY_RETURN_PARTS_SOURCE,
	TEMPORARY_LAZY_CHART_FILE,
	TEMPORARY_LAZY_CHART_PATH,
	TEMPORARY_LAZY_CHART_SOURCE,
	TEMPORARY_LAZY_DRAWER_FILE,
	TEMPORARY_LAZY_DRAWER_PATH,
	TEMPORARY_LAZY_DRAWER_SOURCE,
	TEMPORARY_LITERAL_DEAD_BRANCH_DRAWER_FILE,
	TEMPORARY_LITERAL_DEAD_BRANCH_DRAWER_PATH,
	TEMPORARY_LITERAL_DEAD_BRANCH_DRAWER_SOURCE,
	TEMPORARY_LITERAL_DEAD_BRANCH_PARTS_PATH,
	TEMPORARY_LITERAL_DEAD_BRANCH_PARTS_SOURCE,
	TEMPORARY_NESTED_RETURN_DIV_DRAWER_FILE,
	TEMPORARY_NESTED_RETURN_DIV_DRAWER_PATH,
	TEMPORARY_NESTED_RETURN_DIV_DRAWER_SOURCE,
	TEMPORARY_NESTED_RETURN_PARTS_PATH,
	TEMPORARY_NESTED_RETURN_PARTS_SOURCE,
	TEMPORARY_NS_BASE_ALIAS_DRAWER_FILE,
	TEMPORARY_NS_BASE_ALIAS_DRAWER_PATH,
	TEMPORARY_NS_BASE_ALIAS_DRAWER_SOURCE,
	TEMPORARY_OBJECT_NS_DRAWER_FILE,
	TEMPORARY_OBJECT_NS_DRAWER_PATH,
	TEMPORARY_OBJECT_NS_DRAWER_SOURCE,
	TEMPORARY_OPAQUE_DRAWER_FILE,
	TEMPORARY_OPAQUE_DRAWER_PATH,
	TEMPORARY_OPAQUE_DRAWER_SOURCE,
	TEMPORARY_REASSIGNED_FORM_DRAWER_FILE,
	TEMPORARY_REASSIGNED_FORM_DRAWER_PATH,
	TEMPORARY_REASSIGNED_FORM_DRAWER_SOURCE,
	TEMPORARY_SHIM_CALL_SITE_FILE,
	TEMPORARY_SHIM_CALL_SITE_PATH,
	TEMPORARY_SHIM_CALL_SITE_SOURCE,
	TEMPORARY_SHIM_FILE,
	TEMPORARY_SHIM_PATH,
	TEMPORARY_SHIM_SOURCE,
	TEMPORARY_UNVERIFIABLE_TAG_DRAWER_FILE,
	TEMPORARY_UNVERIFIABLE_TAG_DRAWER_PATH,
	TEMPORARY_UNVERIFIABLE_TAG_DRAWER_SOURCE,
	fixtureRel,
	registerDrawerGuardLifecycle,
	scanDrawerSurfaces,
} from './__tests__/drawer-form-guard-support';

registerDrawerGuardLifecycle();

describe('drawer surface flex chain guard (#990)', () => {
	test('a drawer whose surface, form, body and footer are local identity aliases of the shared components is discovered and rejected', () => {
		// Round 13's BLOCKER 1, verbatim: `const Surface = DrawerContent;
		// const Form = DrawerForm; const Body = DrawerBody; const Footer =
		// DrawerFooter;` + the #990 `<div>` between surface and form shipped
		// 43/43 green because the walk could only begin at tags whose local
		// binding resolved — and a local declaration was a dead end. The
		// entry point now resolves identity chains BEFORE anchor discovery.
		writeFileSync(
			TEMPORARY_ALIASED_ENTIRE_DRAWER_PATH,
			TEMPORARY_ALIASED_ENTIRE_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_ALIASED_ENTIRE_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_ALIASED_ENTIRE_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_ALIASED_ENTIRE_DRAWER_PATH);
		}
	});

	test('the same identity aliases with a clean surface-to-form link stay green', () => {
		// The control for the aliased shape: resolution must make the file
		// ANCHORED, and the clean arrangement must survive the walk.
		writeFileSync(
			TEMPORARY_ALIASED_ENTIRE_CLEAN_DRAWER_PATH,
			TEMPORARY_ALIASED_ENTIRE_CLEAN_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_ALIASED_ENTIRE_CLEAN_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_ALIASED_ENTIRE_CLEAN_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_ALIASED_ENTIRE_CLEAN_DRAWER_PATH);
		}
	});

	test('an identity alias chain longer than one hop is followed to the drawer module', () => {
		// `const Surface2 = Surface;` where `Surface = DrawerContent` — the
		// chain must not stop at the first local hop.
		writeFileSync(
			TEMPORARY_ALIASED_CHAIN_DRAWER_PATH,
			TEMPORARY_ALIASED_CHAIN_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_ALIASED_CHAIN_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_ALIASED_CHAIN_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_ALIASED_CHAIN_DRAWER_PATH);
		}
	});

	test('a conditional whose branches are the same drawer symbol is resolved like an identity alias', () => {
		// `open ? DrawerContent : DrawerContent` is statically the surface —
		// the div above the form must redden.
		writeFileSync(
			TEMPORARY_CONDITIONAL_SAME_SYMBOL_DRAWER_PATH,
			TEMPORARY_CONDITIONAL_SAME_SYMBOL_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CONDITIONAL_SAME_SYMBOL_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CONDITIONAL_SAME_SYMBOL_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CONDITIONAL_SAME_SYMBOL_DRAWER_PATH);
		}
	});

	test('a conditional whose branches disagree is unverifiable: the parts under it redden through the wrapper rule', () => {
		// `open ? DrawerForm : PlainForm` could be either at runtime — the
		// scan must not resolve it to the drawer form, and a body part under
		// it is a structural violation ('other' wrapper).
		writeFileSync(
			TEMPORARY_CONDITIONAL_MIXED_FORM_DRAWER_PATH,
			TEMPORARY_CONDITIONAL_MIXED_FORM_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CONDITIONAL_MIXED_FORM_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CONDITIONAL_MIXED_FORM_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CONDITIONAL_MIXED_FORM_DRAWER_PATH);
		}
	});

	test('a let-reassigned form binding is unverifiable and reddens', () => {
		// `let Form = DrawerForm; if (x) Form = Other;` — the reassignment
		// makes the final binding not statically decidable; the aliased
		// initializer must not be silently trusted.
		writeFileSync(
			TEMPORARY_REASSIGNED_FORM_DRAWER_PATH,
			TEMPORARY_REASSIGNED_FORM_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_REASSIGNED_FORM_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_REASSIGNED_FORM_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_REASSIGNED_FORM_DRAWER_PATH);
		}
	});

	test('a nested return guarded by a literal true is the return that executes — its div reddens', () => {
		// Round 13's IMPORTANT 2, verbatim: `if (true) { return <div>...
		// </div>; } return <DrawerBody />;` — the old collector read only
		// the unreachable clean top-level return. The broken return lives
		// in the HELPER file: the call site has no part tags of its own, so
		// only the expansion through the return collector can redden it.
		writeFileSync(
			TEMPORARY_NESTED_RETURN_PARTS_PATH,
			TEMPORARY_NESTED_RETURN_PARTS_SOURCE,
		);
		writeFileSync(
			TEMPORARY_NESTED_RETURN_DIV_DRAWER_PATH,
			TEMPORARY_NESTED_RETURN_DIV_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_NESTED_RETURN_DIV_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_NESTED_RETURN_DIV_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_NESTED_RETURN_DIV_DRAWER_PATH);
			unlinkSync(TEMPORARY_NESTED_RETURN_PARTS_PATH);
		}
	});

	test('a nested return under a non-literal condition is still read — the broken branch reddens', () => {
		// Both branches can execute, so the union must include the
		// div-wrapped return; dropping nested returns would make this exact
		// shape green again (same cross-file isolation as above).
		writeFileSync(
			TEMPORARY_CONDITIONED_NESTED_RETURN_PARTS_PATH,
			TEMPORARY_CONDITIONED_NESTED_RETURN_PARTS_SOURCE,
		);
		writeFileSync(
			TEMPORARY_CONDITIONED_NESTED_RETURN_DRAWER_PATH,
			TEMPORARY_CONDITIONED_NESTED_RETURN_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CONDITIONED_NESTED_RETURN_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CONDITIONED_NESTED_RETURN_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CONDITIONED_NESTED_RETURN_DRAWER_PATH);
			unlinkSync(TEMPORARY_CONDITIONED_NESTED_RETURN_PARTS_PATH);
		}
	});

	test('an idiomatic early-return body stays green when every return path is clean', () => {
		// The control for multi-return bodies: `if (isEmpty) return null;
		// return <DrawerBody />;` must not blanket-redden block bodies —
		// green with the collector reading every return path.
		writeFileSync(
			TEMPORARY_EARLY_RETURN_PARTS_PATH,
			TEMPORARY_EARLY_RETURN_PARTS_SOURCE,
		);
		writeFileSync(
			TEMPORARY_EARLY_RETURN_CLEAN_DRAWER_PATH,
			TEMPORARY_EARLY_RETURN_CLEAN_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_EARLY_RETURN_CLEAN_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_EARLY_RETURN_CLEAN_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_EARLY_RETURN_CLEAN_DRAWER_PATH);
			unlinkSync(TEMPORARY_EARLY_RETURN_PARTS_PATH);
		}
	});

	test('a part wrapped in an element INSIDE a cross-file helper reddens through the expansion at a clean call site', () => {
		// Round 13's IMPORTANT 3: the old negative carried the div at the
		// call site, so it stayed red even when the imported helper bodies
		// resolved to nothing. Here the div lives in the helper and the call
		// site's surface-to-form link is clean — ONLY the expansion can see
		// the break, so the test dies when cross-file resolution dies.
		writeFileSync(
			TEMPORARY_CROSSFILE_DIV_IN_HELPER_PATH,
			TEMPORARY_CROSSFILE_DIV_IN_HELPER_SOURCE,
		);
		writeFileSync(
			TEMPORARY_CROSSFILE_DIV_IN_HELPER_CALL_SITE_PATH,
			TEMPORARY_CROSSFILE_DIV_IN_HELPER_CALL_SITE_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_DIV_IN_HELPER_CALL_SITE_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_DIV_IN_HELPER_CALL_SITE_FILE),
			);
			// The div-wrapped helper is a structural violation by the
			// round-8 contract ("a helper that wraps the part in a real
			// element IS discovered and judged") — the call-site red comes
			// from the expansion, this one from the wrapper rule.
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_DIV_IN_HELPER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CROSSFILE_DIV_IN_HELPER_CALL_SITE_PATH);
			unlinkSync(TEMPORARY_CROSSFILE_DIV_IN_HELPER_PATH);
		}
	});

	test('the clean counterpart of the div-in-helper pair stays green and is form-bearing only through the expansion', () => {
		// The positive of the pair: chain-preserving helpers, and the FORM
		// also comes from the helper — the call site's formBearing verdict
		// depends on the expansion, so this test dies under the same
		// "helpers resolve to nothing" mutation as the negative.
		writeFileSync(
			TEMPORARY_CROSSFILE_CLEAN_SECTIONS_PATH,
			TEMPORARY_CROSSFILE_CLEAN_SECTIONS_SOURCE,
		);
		writeFileSync(
			TEMPORARY_CROSSFILE_CLEAN_SECTIONS_CALL_SITE_PATH,
			TEMPORARY_CROSSFILE_CLEAN_SECTIONS_CALL_SITE_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_CLEAN_SECTIONS_CALL_SITE_FILE),
			);
			expect(scan.formBearing).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_CLEAN_SECTIONS_CALL_SITE_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_CLEAN_SECTIONS_CALL_SITE_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_CLEAN_SECTIONS_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CROSSFILE_CLEAN_SECTIONS_CALL_SITE_PATH);
			unlinkSync(TEMPORARY_CROSSFILE_CLEAN_SECTIONS_PATH);
		}
	});

	test('an unverifiable local tag anywhere in a discovered file reddens it, even outside the anchored subtree', () => {
		// The entry-point half of the fail-loud boundary: `const Mystery =
		// getSurface(); <Mystery />` next to a clean drawer could be a hidden
		// drawer marker — the file must redden even though no anchor walk
		// reaches the tag. Deleting the file-level unverifiable verdict
		// leaves this exact file green.
		writeFileSync(
			TEMPORARY_UNVERIFIABLE_TAG_DRAWER_PATH,
			TEMPORARY_UNVERIFIABLE_TAG_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_UNVERIFIABLE_TAG_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_UNVERIFIABLE_TAG_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_UNVERIFIABLE_TAG_DRAWER_PATH);
		}
	});

	test('a namespace member reached through a local alias of the namespace import is discovered and rejected', () => {
		// `const D = Drawer;` + `<D.DrawerContent>` — the member-expression
		// base is an identity chain too; the div between surface and form
		// must redden through the same entry-point resolution.
		writeFileSync(
			TEMPORARY_NS_BASE_ALIAS_DRAWER_PATH,
			TEMPORARY_NS_BASE_ALIAS_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_NS_BASE_ALIAS_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_NS_BASE_ALIAS_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_NS_BASE_ALIAS_DRAWER_PATH);
		}
	});

	test('a drawer whose parts resolve through a local object-literal component map is discovered and rejected', () => {
		// Round 15's BLOCKER 1, verbatim: `const Parts = { Surface:
		// DrawerContent, Form: DrawerForm, ... }` + `<Parts.Surface>` — the
		// member lookup must resolve the property's initializer through the
		// symbol graph to the drawer module, or the #990 div between the
		// surface and the form ships green.
		writeFileSync(
			TEMPORARY_OBJECT_NS_DRAWER_PATH,
			TEMPORARY_OBJECT_NS_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_OBJECT_NS_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_OBJECT_NS_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_OBJECT_NS_DRAWER_PATH);
		}
	});

	test('a drawer whose parts resolve through a cross-file export const shim is discovered and rejected', () => {
		// Round 15's BLOCKER 2, verbatim: a helper module binds the drawer
		// exports to local names (`export const Surface = DrawerContent;`)
		// and the call site imports THOSE. The identity chain must follow
		// the export's initializer across the file boundary — the #990 div
		// between the surface and the form reddens only then. The shim file
		// itself has no JSX and stays out of the inventory.
		writeFileSync(TEMPORARY_SHIM_PATH, TEMPORARY_SHIM_SOURCE);
		writeFileSync(
			TEMPORARY_SHIM_CALL_SITE_PATH,
			TEMPORARY_SHIM_CALL_SITE_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_SHIM_CALL_SITE_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_SHIM_CALL_SITE_FILE),
			);
			expect(scan.discovered).not.toContain(fixtureRel(TEMPORARY_SHIM_FILE));
			expect(scan.violations).not.toContain(fixtureRel(TEMPORARY_SHIM_FILE));
		} finally {
			unlinkSync(TEMPORARY_SHIM_CALL_SITE_PATH);
			unlinkSync(TEMPORARY_SHIM_PATH);
		}
	});

	test('a drawer whose every marker is an opaque local binding is discovered and rejected when the file imports the drawer module', () => {
		// Round 15's IMPORTANT 3, verbatim: `const Surface = pick(
		// DrawerContent);` — no tag resolves, so there are no anchors and no
		// call-site parts, but the file imports the drawer module and
		// carries unverifiable markers. That import is the discriminator: it
		// is a drawer file with an opaque marker, and the no-signal file
		// (`const Form = getForm();` with no drawer import anywhere) lacks
		// it, so the inventory does not flood.
		writeFileSync(TEMPORARY_OPAQUE_DRAWER_PATH, TEMPORARY_OPAQUE_DRAWER_SOURCE);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_OPAQUE_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_OPAQUE_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_OPAQUE_DRAWER_PATH);
		}
	});

	test('a structurally perfect drawer that merely declares a lazy() component stays green', () => {
		// Round 15's IMPORTANT 5, verbatim: `const LazyChart = lazy(() =>
		// import('./chart'))` is a runtime component factory — a real local
		// component, not a marker — so the perfect drawer around it must
		// stay green. This is the green half of the paired proof: the
		// opaque fixture above is the red half, and both die when the
		// factory rule is removed (the lazy tag becomes unverifiable and
		// reddens the file).
		writeFileSync(TEMPORARY_LAZY_CHART_PATH, TEMPORARY_LAZY_CHART_SOURCE);
		writeFileSync(TEMPORARY_LAZY_DRAWER_PATH, TEMPORARY_LAZY_DRAWER_SOURCE);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(fixtureRel(TEMPORARY_LAZY_DRAWER_FILE));
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_LAZY_DRAWER_FILE),
			);
			expect(scan.discovered).not.toContain(
				fixtureRel(TEMPORARY_LAZY_CHART_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_LAZY_CHART_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_LAZY_DRAWER_PATH);
			unlinkSync(TEMPORARY_LAZY_CHART_PATH);
		}
	});

	test('a same-symbol-conditional drawer with a clean surface-to-form link stays green', () => {
		// Round 15's MINOR 6 — the missing control: every marker routed
		// through `isOpen ? DrawerX : DrawerX`, no intermediate element.
		// ONLY the same-symbol conditional resolution keeps this green;
		// kill that resolution and every marker becomes unverifiable and
		// the file reddens.
		writeFileSync(
			TEMPORARY_CONDITIONAL_SAME_SYMBOL_CLEAN_DRAWER_PATH,
			TEMPORARY_CONDITIONAL_SAME_SYMBOL_CLEAN_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CONDITIONAL_SAME_SYMBOL_CLEAN_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CONDITIONAL_SAME_SYMBOL_CLEAN_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CONDITIONAL_SAME_SYMBOL_CLEAN_DRAWER_PATH);
		}
	});

	test('a return behind a literal-true branch that can never execute does not redden the call site', () => {
		// The literal-condition precision: the executing branch is clean and
		// the div-wrapped branch is dead code — the union without the
		// literal evaluation would redden the call site with a return that
		// can never execute.
		writeFileSync(
			TEMPORARY_LITERAL_DEAD_BRANCH_PARTS_PATH,
			TEMPORARY_LITERAL_DEAD_BRANCH_PARTS_SOURCE,
		);
		writeFileSync(
			TEMPORARY_LITERAL_DEAD_BRANCH_DRAWER_PATH,
			TEMPORARY_LITERAL_DEAD_BRANCH_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_LITERAL_DEAD_BRANCH_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_LITERAL_DEAD_BRANCH_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_LITERAL_DEAD_BRANCH_DRAWER_PATH);
			unlinkSync(TEMPORARY_LITERAL_DEAD_BRANCH_PARTS_PATH);
		}
	});
});
