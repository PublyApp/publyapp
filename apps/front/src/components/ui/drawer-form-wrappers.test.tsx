/**
 * @vitest-environment jsdom
 *
 * Drawer surface flex chain guard (#990): wrapper resolution of the scanned drawers.
 * One slice of the former drawer-form.test.tsx; the scanner, fixtures and
 * helpers live in drawer-form-guard-support.ts.
 */
import { unlinkSync, writeFileSync } from 'node:fs';

import { describe, expect, test } from 'vitest';

import {
	TEMPORARY_BARE_WRAPPER_DRAWER_FILE,
	TEMPORARY_BARE_WRAPPER_DRAWER_PATH,
	TEMPORARY_BARE_WRAPPER_DRAWER_SOURCE,
	TEMPORARY_CONDITIONAL_DRAWER_FILE,
	TEMPORARY_CONDITIONAL_DRAWER_PATH,
	TEMPORARY_CONDITIONAL_DRAWER_SOURCE,
	TEMPORARY_CROSSFILE_DIRECT_FORM_FILE,
	TEMPORARY_CROSSFILE_DIRECT_FORM_PATH,
	TEMPORARY_CROSSFILE_DIRECT_FORM_SOURCE,
	TEMPORARY_CROSSFILE_DIV_ABOVE_FORM_FILE,
	TEMPORARY_CROSSFILE_DIV_ABOVE_FORM_PATH,
	TEMPORARY_CROSSFILE_DIV_ABOVE_FORM_SOURCE,
	TEMPORARY_CROSSFILE_FORM_DIRECT_FILE,
	TEMPORARY_CROSSFILE_FORM_DIRECT_PATH,
	TEMPORARY_CROSSFILE_FORM_DIRECT_SOURCE,
	TEMPORARY_CROSSFILE_FORM_DIV_ABOVE_FILE,
	TEMPORARY_CROSSFILE_FORM_DIV_ABOVE_PATH,
	TEMPORARY_CROSSFILE_FORM_DIV_ABOVE_SOURCE,
	TEMPORARY_CROSSFILE_FORM_HELPER_FILE,
	TEMPORARY_CROSSFILE_FORM_HELPER_PATH,
	TEMPORARY_CROSSFILE_FORM_HELPER_SOURCE,
	TEMPORARY_CROSSFILE_PARTS_FILE,
	TEMPORARY_CROSSFILE_PARTS_PATH,
	TEMPORARY_CROSSFILE_PARTS_SOURCE,
	TEMPORARY_DEFINITION_HELPER_FILE,
	TEMPORARY_DEFINITION_HELPER_PATH,
	TEMPORARY_DEFINITION_HELPER_SOURCE,
	TEMPORARY_DIV_ABOVE_FORM_DRAWER_FILE,
	TEMPORARY_DIV_ABOVE_FORM_DRAWER_PATH,
	TEMPORARY_DIV_ABOVE_FORM_DRAWER_SOURCE,
	TEMPORARY_DIV_PASSTHROUGH_HELPER_FILE,
	TEMPORARY_DIV_PASSTHROUGH_HELPER_PATH,
	TEMPORARY_DIV_PASSTHROUGH_HELPER_SOURCE,
	TEMPORARY_DIV_WRAPPED_PARTS_DRAWER_FILE,
	TEMPORARY_DIV_WRAPPED_PARTS_DRAWER_PATH,
	TEMPORARY_DIV_WRAPPED_PARTS_DRAWER_SOURCE,
	TEMPORARY_FOOTER_ONLY_DRAWER_FILE,
	TEMPORARY_FOOTER_ONLY_DRAWER_PATH,
	TEMPORARY_FOOTER_ONLY_DRAWER_SOURCE,
	TEMPORARY_FRAGMENT_PASSTHROUGH_HELPER_FILE,
	TEMPORARY_FRAGMENT_PASSTHROUGH_HELPER_PATH,
	TEMPORARY_FRAGMENT_PASSTHROUGH_HELPER_SOURCE,
	TEMPORARY_HELPER_DIV_WRAPPED_PART_FILE,
	TEMPORARY_HELPER_DIV_WRAPPED_PART_PATH,
	TEMPORARY_HELPER_DIV_WRAPPED_PART_SOURCE,
	TEMPORARY_HELPER_HIDDEN_DIV_ABOVE_FORM_DRAWER_FILE,
	TEMPORARY_HELPER_HIDDEN_DIV_ABOVE_FORM_DRAWER_PATH,
	TEMPORARY_HELPER_HIDDEN_DIV_ABOVE_FORM_DRAWER_SOURCE,
	TEMPORARY_INNER_FORM_DIRECT_DRAWER_FILE,
	TEMPORARY_INNER_FORM_DIRECT_DRAWER_PATH,
	TEMPORARY_INNER_FORM_DIRECT_DRAWER_SOURCE,
	TEMPORARY_INNER_FORM_DIV_ABOVE_DRAWER_FILE,
	TEMPORARY_INNER_FORM_DIV_ABOVE_DRAWER_PATH,
	TEMPORARY_INNER_FORM_DIV_ABOVE_DRAWER_SOURCE,
	TEMPORARY_LOCAL_SHADOW_DRAWER_FILE,
	TEMPORARY_LOCAL_SHADOW_DRAWER_PATH,
	TEMPORARY_LOCAL_SHADOW_DRAWER_SOURCE,
	TEMPORARY_NEW_DRAWER_FILE,
	TEMPORARY_NEW_DRAWER_PATH,
	TEMPORARY_NEW_DRAWER_SOURCE,
	TEMPORARY_NODELESS_WRAPPERS_DRAWER_FILE,
	TEMPORARY_NODELESS_WRAPPERS_DRAWER_PATH,
	TEMPORARY_NODELESS_WRAPPERS_DRAWER_SOURCE,
	TEMPORARY_REGRESSED_DRAWER_SOURCE,
	TEMPORARY_UNRESOLVED_DRAWER_FILE,
	TEMPORARY_UNRESOLVED_DRAWER_PATH,
	TEMPORARY_UNRESOLVED_DRAWER_SOURCE,
	fixtureRel,
	registerDrawerGuardLifecycle,
	scanDrawerSurfaces,
} from './__tests__/drawer-form-guard-support';

registerDrawerGuardLifecycle();

describe('drawer surface flex chain guard (#990)', () => {
	test('a same-named local declaration is rejected even when it shadows a DrawerForm import', () => {
		writeFileSync(
			TEMPORARY_LOCAL_SHADOW_DRAWER_PATH,
			TEMPORARY_LOCAL_SHADOW_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_LOCAL_SHADOW_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_LOCAL_SHADOW_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_LOCAL_SHADOW_DRAWER_PATH);
		}
	});

	test('an aliased DrawerForm import that cannot be resolved is rejected, not guessed', () => {
		writeFileSync(
			TEMPORARY_UNRESOLVED_DRAWER_PATH,
			TEMPORARY_UNRESOLVED_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_UNRESOLVED_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_UNRESOLVED_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_UNRESOLVED_DRAWER_PATH);
		}
	});

	test('a wrapper that is neither imported nor declared anywhere is rejected', () => {
		writeFileSync(
			TEMPORARY_BARE_WRAPPER_DRAWER_PATH,
			TEMPORARY_BARE_WRAPPER_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_BARE_WRAPPER_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_BARE_WRAPPER_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_BARE_WRAPPER_DRAWER_PATH);
		}
	});

	test('a conditional body still counts as a direct child of the drawer form', () => {
		writeFileSync(
			TEMPORARY_CONDITIONAL_DRAWER_PATH,
			TEMPORARY_CONDITIONAL_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CONDITIONAL_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CONDITIONAL_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CONDITIONAL_DRAWER_PATH);
		}
	});

	test('a drawer body under Suspense and a footer in an explicit Fragment are still direct children of the form', () => {
		writeFileSync(
			TEMPORARY_NODELESS_WRAPPERS_DRAWER_PATH,
			TEMPORARY_NODELESS_WRAPPERS_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_NODELESS_WRAPPERS_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_NODELESS_WRAPPERS_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_NODELESS_WRAPPERS_DRAWER_PATH);
		}
	});

	test('a fixture path rewritten between scans is scanned as its current content', () => {
		// Round 11's MINOR 5: the shared ts-morph project (35651a2c) never
		// re-reads a path it has parsed, so "correct passes, broken fails,
		// same temp path" silently scanned the first content twice. Round
		// 16's content-based freshness reconciliation must re-read the
		// rewritten fixture — and only the rewritten one: this test is the
		// single content change in the suite, so it is also the single
		// (intended) compiler-program rebuild.
		writeFileSync(TEMPORARY_NEW_DRAWER_PATH, TEMPORARY_NEW_DRAWER_SOURCE);
		try {
			const first = scanDrawerSurfaces();
			expect(first.discovered).toContain(fixtureRel(TEMPORARY_NEW_DRAWER_FILE));
			expect(first.violations).not.toContain(
				fixtureRel(TEMPORARY_NEW_DRAWER_FILE),
			);

			writeFileSync(
				TEMPORARY_NEW_DRAWER_PATH,
				TEMPORARY_REGRESSED_DRAWER_SOURCE,
			);
			const second = scanDrawerSurfaces();
			expect(second.discovered).toContain(
				fixtureRel(TEMPORARY_NEW_DRAWER_FILE),
			);
			expect(second.violations).toContain(
				fixtureRel(TEMPORARY_NEW_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_NEW_DRAWER_PATH);
		}
	});

	test('a composition helper that renders DrawerBody directly is a definition site, not a drawer call site', () => {
		writeFileSync(
			TEMPORARY_DEFINITION_HELPER_PATH,
			TEMPORARY_DEFINITION_HELPER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).not.toContain(
				fixtureRel(TEMPORARY_DEFINITION_HELPER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_DEFINITION_HELPER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_DEFINITION_HELPER_PATH);
		}
	});

	test('a drawer part wrapped in an intermediate element is a structural violation', () => {
		writeFileSync(
			TEMPORARY_DIV_WRAPPED_PARTS_DRAWER_PATH,
			TEMPORARY_DIV_WRAPPED_PARTS_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_DIV_WRAPPED_PARTS_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_DIV_WRAPPED_PARTS_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_DIV_WRAPPED_PARTS_DRAWER_PATH);
		}
	});

	test('a footer-only drawer is discovered, pinning the DrawerFooter half of discovery', () => {
		writeFileSync(
			TEMPORARY_FOOTER_ONLY_DRAWER_PATH,
			TEMPORARY_FOOTER_ONLY_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_FOOTER_ONLY_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_FOOTER_ONLY_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_FOOTER_ONLY_DRAWER_PATH);
		}
	});

	test('a form sitting under an intermediate element inside the surface is a structural violation', () => {
		writeFileSync(
			TEMPORARY_DIV_ABOVE_FORM_DRAWER_PATH,
			TEMPORARY_DIV_ABOVE_FORM_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_DIV_ABOVE_FORM_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_DIV_ABOVE_FORM_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_DIV_ABOVE_FORM_DRAWER_PATH);
		}
	});

	test('definition-site parts do not hide a broken surface-to-form link: a div above the form still reddens when every part tag sits behind a chain-preserving helper', () => {
		writeFileSync(
			TEMPORARY_HELPER_HIDDEN_DIV_ABOVE_FORM_DRAWER_PATH,
			TEMPORARY_HELPER_HIDDEN_DIV_ABOVE_FORM_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_HELPER_HIDDEN_DIV_ABOVE_FORM_DRAWER_FILE),
			);
			expect(scan.formBearing).toContain(
				fixtureRel(TEMPORARY_HELPER_HIDDEN_DIV_ABOVE_FORM_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_HELPER_HIDDEN_DIV_ABOVE_FORM_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_HELPER_HIDDEN_DIV_ABOVE_FORM_DRAWER_PATH);
		}
	});

	test('a same-file sub-component rendering the form under an intermediate element is a violation and form-bearing', () => {
		// Round 11's IMPORTANT 1: the form behind a same-file sub-component
		// used to make the file legally "formless" — 28/28 green with the
		// #990 break, and the CORRECT inventory filing was the one that
		// reddened. The walk must resolve what `<InnerForm />` renders: the
		// form occurrence carries the div on its chain (formLinkBroken), and
		// the file is form-bearing either way, so filing it in the formless
		// list reddens the inventory equality.
		writeFileSync(
			TEMPORARY_INNER_FORM_DIV_ABOVE_DRAWER_PATH,
			TEMPORARY_INNER_FORM_DIV_ABOVE_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_INNER_FORM_DIV_ABOVE_DRAWER_FILE),
			);
			expect(scan.formBearing).toContain(
				fixtureRel(TEMPORARY_INNER_FORM_DIV_ABOVE_DRAWER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_INNER_FORM_DIV_ABOVE_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_INNER_FORM_DIV_ABOVE_DRAWER_PATH);
		}
	});

	test('a same-file sub-component rendering the form directly under the surface is clean', () => {
		// The correct arrangement — the form behind a same-file sub-component
		// with NO intermediate element — must stay green: the walk resolves
		// the form occurrence with an empty chain, and the parts inside the
		// sub-component keep their direct-children verdict.
		writeFileSync(
			TEMPORARY_INNER_FORM_DIRECT_DRAWER_PATH,
			TEMPORARY_INNER_FORM_DIRECT_DRAWER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_INNER_FORM_DIRECT_DRAWER_FILE),
			);
			expect(scan.formBearing).toContain(
				fixtureRel(TEMPORARY_INNER_FORM_DIRECT_DRAWER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_INNER_FORM_DIRECT_DRAWER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_INNER_FORM_DIRECT_DRAWER_PATH);
		}
	});

	test('drawer parts produced by a cross-file helper are judged at the call site', () => {
		// Round 11's IMPORTANT 2: parts extracted into a helper FILE used to
		// leave the call site with zero part tags, so it was never
		// discovered. The call site's anchored walk now expands the helpers
		// and reddens the #990 break one level up (the div above the form);
		// the helper file itself is a definition site and stays out of both
		// the inventory and the violations.
		writeFileSync(
			TEMPORARY_CROSSFILE_PARTS_PATH,
			TEMPORARY_CROSSFILE_PARTS_SOURCE,
		);
		writeFileSync(
			TEMPORARY_CROSSFILE_DIV_ABOVE_FORM_PATH,
			TEMPORARY_CROSSFILE_DIV_ABOVE_FORM_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_DIV_ABOVE_FORM_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_DIV_ABOVE_FORM_FILE),
			);
			expect(scan.discovered).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_PARTS_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_PARTS_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CROSSFILE_DIV_ABOVE_FORM_PATH);
			unlinkSync(TEMPORARY_CROSSFILE_PARTS_PATH);
		}
	});

	test('drawer parts produced by a cross-file helper directly under the form are clean', () => {
		// The correct cross-file arrangement — the same helpers, no
		// intermediate element — must stay green: the expanded parts resolve
		// with an empty chain.
		writeFileSync(
			TEMPORARY_CROSSFILE_PARTS_PATH,
			TEMPORARY_CROSSFILE_PARTS_SOURCE,
		);
		writeFileSync(
			TEMPORARY_CROSSFILE_DIRECT_FORM_PATH,
			TEMPORARY_CROSSFILE_DIRECT_FORM_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_DIRECT_FORM_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_DIRECT_FORM_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CROSSFILE_DIRECT_FORM_PATH);
			unlinkSync(TEMPORARY_CROSSFILE_PARTS_PATH);
		}
	});

	test('a cross-file helper rendering the drawer form is judged at the call site and makes it form-bearing', () => {
		// The form one hop further: rendered by a helper FILE. The call site
		// has no `DrawerForm` tag of its own — formBearing must come from the
		// walk's form occurrence, and the div above the helper reddens
		// through the expansion. The helper file is a definition site and
		// stays out of the violations.
		writeFileSync(
			TEMPORARY_CROSSFILE_FORM_HELPER_PATH,
			TEMPORARY_CROSSFILE_FORM_HELPER_SOURCE,
		);
		writeFileSync(
			TEMPORARY_CROSSFILE_FORM_DIV_ABOVE_PATH,
			TEMPORARY_CROSSFILE_FORM_DIV_ABOVE_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_FORM_DIV_ABOVE_FILE),
			);
			expect(scan.formBearing).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_FORM_DIV_ABOVE_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_FORM_DIV_ABOVE_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_FORM_HELPER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CROSSFILE_FORM_DIV_ABOVE_PATH);
			unlinkSync(TEMPORARY_CROSSFILE_FORM_HELPER_PATH);
		}
	});

	test('a cross-file helper rendering the drawer form directly under the surface is clean', () => {
		writeFileSync(
			TEMPORARY_CROSSFILE_FORM_HELPER_PATH,
			TEMPORARY_CROSSFILE_FORM_HELPER_SOURCE,
		);
		writeFileSync(
			TEMPORARY_CROSSFILE_FORM_DIRECT_PATH,
			TEMPORARY_CROSSFILE_FORM_DIRECT_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_FORM_DIRECT_FILE),
			);
			expect(scan.formBearing).toContain(
				fixtureRel(TEMPORARY_CROSSFILE_FORM_DIRECT_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_CROSSFILE_FORM_DIRECT_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_CROSSFILE_FORM_DIRECT_PATH);
			unlinkSync(TEMPORARY_CROSSFILE_FORM_HELPER_PATH);
		}
	});

	test('a helper whose own body wraps the part in an element reddens through the expansion', () => {
		// The div is inside the DEFINITION, so only the expansion can see it:
		// the part's chain must carry the div and redden. This pins the
		// part-occurrence chain recording (dropping it would leave the #990
		// break green in the helper-inside-div shape).
		writeFileSync(
			TEMPORARY_HELPER_DIV_WRAPPED_PART_PATH,
			TEMPORARY_HELPER_DIV_WRAPPED_PART_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_HELPER_DIV_WRAPPED_PART_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_HELPER_DIV_WRAPPED_PART_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_HELPER_DIV_WRAPPED_PART_PATH);
		}
	});

	test('parts passed into a div-passthrough helper land behind the div and redden', () => {
		// `{children}` inside a definition hands the reference's own JSX
		// children to that position — the walk must continue with them and
		// the div already on the chain. Dropping the marker continuation
		// would make this exact shape green again.
		writeFileSync(
			TEMPORARY_DIV_PASSTHROUGH_HELPER_PATH,
			TEMPORARY_DIV_PASSTHROUGH_HELPER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_DIV_PASSTHROUGH_HELPER_FILE),
			);
			expect(scan.violations).toContain(
				fixtureRel(TEMPORARY_DIV_PASSTHROUGH_HELPER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_DIV_PASSTHROUGH_HELPER_PATH);
		}
	});

	test('parts passed into a fragment-passthrough helper stay direct children of the form', () => {
		// The positive control for the marker: a fragment passthrough is
		// transparent, so the parts land directly in the form and the file
		// must stay green.
		writeFileSync(
			TEMPORARY_FRAGMENT_PASSTHROUGH_HELPER_PATH,
			TEMPORARY_FRAGMENT_PASSTHROUGH_HELPER_SOURCE,
		);

		try {
			const scan = scanDrawerSurfaces();
			expect(scan.discovered).toContain(
				fixtureRel(TEMPORARY_FRAGMENT_PASSTHROUGH_HELPER_FILE),
			);
			expect(scan.violations).not.toContain(
				fixtureRel(TEMPORARY_FRAGMENT_PASSTHROUGH_HELPER_FILE),
			);
		} finally {
			unlinkSync(TEMPORARY_FRAGMENT_PASSTHROUGH_HELPER_PATH);
		}
	});
});
