// @vitest-environment node
/**
 * #1059 — restate the "refocus issues no redirect-code refetch" e2e assertion
 * as a structural invariant at the seam.
 *
 * The e2e spec `tab-refocus-stability.spec.ts` observes the live network over a
 * bounded window and passes when no `/auth/redirect-code` request lands — that
 * proves "not yet", not "never". The real reason refocus is silent is the
 * declaration of the surface-session query (`lib/query/surface-session.ts`):
 * `refetchOnWindowFocus: false` plus `staleTime: Infinity`, asserted here
 * directly on the options the leaf hands to TanStack Query (the shell reads it
 * through `authSurfaceApi.surfaceRedirectCode.useQuery`). No running stack.
 *
 * Proof is paired: flip `refetchOnWindowFocus` to `true` in
 * `surface-session.ts` and this test goes RED; restore `false` and it goes
 * GREEN.
 */
import { describe, expect, test } from 'vitest';
import { authSurfaceApi } from '~/lib/query/surface-session';

describe('surface-redirect-code query refocus invariant (BUG-1, #1059)', () => {
	test('the shell configures the redirect-code query so a tab refocus never refetches it', () => {
		const options = authSurfaceApi.surfaceRedirectCode.getOptions('staff');

		// A refocus must NOT re-trigger this query — structural, not observed.
		expect(options.refetchOnWindowFocus).toBe(false);

		// Session-stable: the surface a token belongs to only changes on
		// login/logout, so the entry is fresh forever and never goes stale on
		// refocus either.
		expect(options.staleTime).toBe(Infinity);

		// A transient 5xx must not blank a settled route via retry churn.
		expect(options.retry).toBe(false);
	});
});
