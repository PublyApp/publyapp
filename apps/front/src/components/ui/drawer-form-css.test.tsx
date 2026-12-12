/**
 * @vitest-environment jsdom
 *
 * Drawer surface flex chain guard (#990): SIGTERM cleanup and the app.css geometry rules.
 * One slice of the former drawer-form.test.tsx; the scanner, fixtures and
 * helpers live in drawer-form-guard-support.ts.
 */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

import type { AtRule } from 'postcss';
import { describe, expect, test } from 'vitest';

import {
	SIGNAL_PROBE_EXIT_ONLY,
	SIGNAL_PROBE_WITH_HANDLERS,
	findCascadeWinningSelector,
	findConditionalDrawerFormGeometryRules,
	runSignalProbeChild,
	registerDrawerGuardLifecycle,
} from './__tests__/drawer-form-guard-support';

registerDrawerGuardLifecycle();

describe('drawer surface flex chain guard (#990)', () => {
	test('SIGTERM runs the guard signal handlers, removes the temp directory and dies of the signal', async () => {
		// Round 13's IMPORTANT 4: `process.on('exit')` does not run when the
		// process dies on a signal, so the round-12 crash net leaked the
		// whole temp dir on SIGTERM — exactly how CI cancels a job. The
		// child below requires the guard's OWN drawer-guard-tmp-dir.ts, so
		// this exercises the exact registration a cancelled run goes
		// through, and dies if the signal handlers are removed.
		// Round 17's IMPORTANT 5: the handlers used to `process.exit(1)`,
		// replacing the signal with a fabricated failure status. A run that
		// dies of the signal reports it as such — the exit event carries
		// code null and signal "SIGTERM" — so the child must be observed
		// dying of SIGTERM, not exiting with any invented code.
		const handled = await runSignalProbeChild(
			SIGNAL_PROBE_WITH_HANDLERS,
			'SIGTERM',
		);
		expect(existsSync(handled.dirPath)).toBe(false);
		expect(handled.exitSignal).toBe('SIGTERM');
		expect(handled.exitCode).toBeNull();

		// The control: the round-13 shape (exit handler only) really does
		// leak — the process dies on the signal and no handler runs. This
		// pins that the probe above is exercising the signal path, and
		// documents the defect the handlers close. A signal death is also
		// not a 0 exit.
		const leaked = await runSignalProbeChild(SIGNAL_PROBE_EXIT_ONLY, 'SIGTERM');
		try {
			expect(existsSync(leaked.dirPath)).toBe(true);
			expect(leaked.exitSignal).toBe('SIGTERM');
			expect(leaked.exitCode).toBeNull();
		} finally {
			rmSync(leaked.dirPath, { recursive: true, force: true });
		}
	});
	test('app.css gives .publy-drawer-form the flex geometry as the highest-specificity unconditional rule', () => {
		const appCssSource = readFileSync(
			path.resolve(import.meta.dirname, '../../styles/app.css'),
			'utf8',
		);

		// Round 21's IMPORTANT 3: specificity decides the cascade winner, not
		// source order — a `.publy-drawer .publy-drawer-form` compound
		// declared BEFORE the plain `.publy-drawer-form` rule would still win,
		// and the old "last matching rule" assumption missed exactly that. The
		// ranking below stays scoped to the ALWAYS-applying selectors (a rule
		// nested in `@media`/`@supports` only applies within its own
		// condition, which is not decidable from source alone — see
		// `isNestedInConditionalAtRule`).
		//
		// Round 24's IMPORTANT 4 closes the conditional side BY CONSTRUCTION
		// at the source lane instead of sampling ever-more widths: a
		// conditional rule that targets the drawer form and changes its
		// geometry is a violation no matter which widths the browser lane
		// samples. The e2e spec (`e2e/drawer-form-scroll-geometry.spec.ts`)
		// verifies the real geometry at sampled viewports; this assertion
		// makes a new conditional override redden in the same run CI runs,
		// without a human remembering to add another width.
		const geometryEntry = findCascadeWinningSelector(
			appCssSource,
			'.publy-drawer-form',
		);
		expect(geometryEntry).not.toBeNull();
		expect(geometryEntry?.selector).toBe('.publy-drawer-form');

		const conditionalGeometryRules =
			findConditionalDrawerFormGeometryRules(appCssSource);
		expect(conditionalGeometryRules).toEqual([]);

		const applyParams = (geometryEntry?.rule.nodes ?? [])
			.filter(
				(node): node is AtRule =>
					node.type === 'atrule' && node.name === 'apply',
			)
			.flatMap((node) => node.params.trim().split(/\s+/));

		// Round 11's MINOR 6: the geometry is the PRESENCE of the four
		// utilities, not their order — reordering or extending the rule is
		// semantically identical CSS and must stay green. A deleted utility
		// still reddens.
		const requiredUtilities = ['flex', 'min-h-0', 'flex-1', 'flex-col'];
		expect(
			requiredUtilities.every((utility) => applyParams.includes(utility)),
		).toBe(true);
	});

	test('a conditional rule that changes the drawer form geometry is a violation at any width', () => {
		// Round 24's IMPORTANT 4 paired proof: the reviewer's exact escape —
		// `@media (min-width: 1025px) { .publy-drawer .publy-drawer-form {
		// display: block; } }` — is inactive at every committed browser sample
		// (600/900/1024) and higher-specificity at 1025px+, so a finite width
		// list can never cover it. The source lane closes it by construction:
		// the conditional geometry rule is detected and the fixture-style
		// assertion reddens. The control proves a conditional rule that does
		// NOT touch the geometry (padding only) is not a false positive.
		const breakingSource = `
@media (min-width: 1025px) {
	.publy-drawer .publy-drawer-form {
		display: block;
	}
}

.publy-drawer-form {
	@apply flex min-h-0 flex-1 flex-col;
}
`;
		expect(findConditionalDrawerFormGeometryRules(breakingSource)).toEqual([
			{
				atRule: '@media (min-width: 1025px)',
				selector: '.publy-drawer .publy-drawer-form',
			},
		]);

		const harmlessSource = `
@media (max-width: 639px) {
	.publy-drawer-form {
		padding: 0 10px;
	}
}

.publy-drawer-form {
	@apply flex min-h-0 flex-1 flex-col;
}
`;
		expect(findConditionalDrawerFormGeometryRules(harmlessSource)).toEqual([]);
	});

	test('a conditional rule that @applies a display utility is a violation at any width', () => {
		// Round 26's IMPORTANT 4, verbatim: the reviewer's mutation wrote
		// `@apply block` inside the media query. Round 24's finder compared
		// the @apply UTILITY tokens against CSS PROPERTY names — `block` is a
		// display utility, not the `display` property — so the rule was
		// invisible and the round-23 conditional escape shipped with the
		// real-CSS assertion still green. The @apply branch must resolve what
		// each utility actually sets (property against property), so
		// `@apply block` — and the geometry families (flex-direction,
		// min-height, overflow, flex) — redden, while a non-geometry utility
		// (`p-4`) and the flex/overflow tokens that are not geometry
		// (`flex-wrap`, `overflow-wrap-break-word`) stay green.
		const breakingSource = `
@media (min-width: 1025px) {
	.publy-drawer .publy-drawer-form {
		@apply block;
	}
}

.publy-drawer-form {
	@apply flex min-h-0 flex-1 flex-col;
}
`;
		expect(findConditionalDrawerFormGeometryRules(breakingSource)).toEqual([
			{
				atRule: '@media (min-width: 1025px)',
				selector: '.publy-drawer .publy-drawer-form',
			},
		]);

		// The rest of the geometry families are caught through the same
		// resolution, including an arbitrary-value utility, which names its
		// property directly.
		const geometryFamilySource = `
@media (min-width: 1025px) {
	.publy-drawer .publy-drawer-form {
		@apply flex-col min-h-0 overflow-hidden flex-1 [display:block];
	}
}

.publy-drawer-form {
	@apply flex min-h-0 flex-1 flex-col;
}
`;
		expect(
			findConditionalDrawerFormGeometryRules(geometryFamilySource),
		).toEqual([
			{
				atRule: '@media (min-width: 1025px)',
				selector: '.publy-drawer .publy-drawer-form',
			},
		]);

		// Non-geometry @apply utilities stay green — and the `flex-wrap`/
		// `overflow-wrap-*` tokens are resolved explicitly so the
		// `flex-`/`overflow-` prefixes do not false-positive on them.
		const harmlessSource = `
@media (max-width: 639px) {
	.publy-drawer-form {
		@apply p-4 flex-wrap overflow-wrap-break-word;
	}
}

.publy-drawer-form {
	@apply flex min-h-0 flex-1 flex-col;
}
`;
		expect(findConditionalDrawerFormGeometryRules(harmlessSource)).toEqual([]);
	});

	test('a conditional rule that @applies an unresolvable utility is a violation at any width', () => {
		// Round 28's IMPORTANT 6, verbatim: the reviewer's mutation wrote
		// `@apply sr-only` inside the media query. `sr-only` sets
		// `overflow: hidden` (and other layout properties), and
		// DRAWER_FORM_GEOMETRY_PROPERTIES includes `overflow` — but the
		// resolver returned `[]` for every token it did not recognize, so an
		// undecidable geometry fact read as "harmless" and the rule was
		// invisible. Resolution is now three-valued: a token the resolver
		// cannot resolve is a REPORT, while a token it can prove
		// non-geometry (an arbitrary value naming a non-geometry property,
		// `flex-wrap`, `overflow-wrap-*`, the padding/margin families) stays
		// green.
		const breakingSource = `
@media (min-width: 1025px) {
	.publy-drawer .publy-drawer-form {
		@apply sr-only;
	}
}

.publy-drawer-form {
	@apply flex min-h-0 flex-1 flex-col;
}
`;
		expect(findConditionalDrawerFormGeometryRules(breakingSource)).toEqual([
			{
				atRule: '@media (min-width: 1025px)',
				selector: '.publy-drawer .publy-drawer-form',
			},
		]);

		// Provably non-geometry utilities stay green: an arbitrary value
		// names its property directly, the explicit non-geometry tokens are
		// resolved, and the padding/margin families set only padding/margin.
		const harmlessSource = `
@media (max-width: 639px) {
	.publy-drawer-form {
		@apply p-4 px-2 flex-wrap overflow-wrap-break-word [text-align:center];
	}
}

.publy-drawer-form {
	@apply flex min-h-0 flex-1 flex-col;
}
`;
		expect(findConditionalDrawerFormGeometryRules(harmlessSource)).toEqual([]);
	});

	test('a higher-specificity unconditional rule declared earlier still wins the cascade ranking', () => {
		// Round 21's IMPORTANT 3 paired proof, verbatim shape from the
		// review: an earlier `.publy-drawer .publy-drawer-form` compound
		// (higher specificity) beats a LATER plain `.publy-drawer-form` rule
		// in the real cascade. The old "last matching rule" heuristic would
		// have picked the later, losing rule.
		const source = `
.publy-drawer .publy-drawer-form {
	display: block;
}

.publy-drawer-form {
	@apply flex min-h-0 flex-1 flex-col;
}
`;
		const winner = findCascadeWinningSelector(source, '.publy-drawer-form');
		expect(winner?.selector).toBe('.publy-drawer .publy-drawer-form');

		// The control: with equal specificity, source order breaks the tie —
		// the later plain rule wins over an earlier plain rule.
		const equalSpecificitySource = `
.publy-drawer-form {
	display: block;
}

.publy-drawer-form {
	@apply flex min-h-0 flex-1 flex-col;
}
`;
		const equalSpecificityWinner = findCascadeWinningSelector(
			equalSpecificitySource,
			'.publy-drawer-form',
		);
		expect(equalSpecificityWinner?.rule.toString()).toContain('@apply');

		// A rule nested in `@media`/`@supports` is excluded from the
		// unconditional ranking entirely, no matter its specificity — the
		// unconditional plain rule remains the reported winner.
		const conditionalSource = `
@media (min-width: 901px) {
	.publy-drawer .publy-drawer-form {
		display: block;
	}
}

.publy-drawer-form {
	@apply flex min-h-0 flex-1 flex-col;
}
`;
		const conditionalWinner = findCascadeWinningSelector(
			conditionalSource,
			'.publy-drawer-form',
		);
		expect(conditionalWinner?.selector).toBe('.publy-drawer-form');
	});
});
