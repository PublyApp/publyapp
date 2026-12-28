/**
 * @vitest-environment jsdom
 *
 * #1059 — restate the "refocus issues no redirect-code refetch" e2e assertion
 * as a structural invariant at the seam.
 *
 * The e2e spec `tab-refocus-stability.spec.ts` observes the live network over a
 * bounded window: it proves "not yet", not "never". The real reason refocus is
 * silent is the declaration of the surface-session query
 * (`lib/query/surface-session.ts`): `refetchOnWindowFocus: false` plus
 * `staleTime: Infinity`, asserted on the declaration AND on the options the
 * real `RoutedShell` registers in the cache. No running stack.
 *
 * Proof is paired: flip `refetchOnWindowFocus` to `true` in the declaration or
 * at the shell's call site and this test goes RED.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { authSurfaceApi } from '~/lib/query/surface-session';

import type { ParsedSessionTokens } from '@org/shared-ts/lib/session/parse';

type MockMatch = {
	_notFound?: boolean;
	pathname: string;
	routeId: string;
	search?: Record<string, unknown>;
};

const mocks = vi.hoisted(() => ({
	matches: [] as MockMatch[],
	tokens: { staffToken: 'staff-tok' } satisfies ParsedSessionTokens,
}));

vi.mock('@tanstack/react-router', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('@tanstack/react-router')>();
	return {
		...actual,
		Link: ({ children, ...props }: React.ComponentProps<'a'>) => (
			<a {...props}>{children}</a>
		),
		useLocation: () => ({ pathname: '/staff/staff-users', searchStr: '' }),
		useRouterState: ({
			select,
		}: {
			select: (state: { location: { state: { __TSR_index: number } } }) => void;
		}) => select({ location: { state: { __TSR_index: 0 } } }),
		useMatches: ({ select }: { select: (matches: MockMatch[]) => void }) =>
			select(mocks.matches),
	};
});

vi.mock('react-i18next', async (importOriginal) => {
	const actual = await importOriginal<typeof import('react-i18next')>();
	return { ...actual, useTranslation: () => ({ t: (key: string) => key }) };
});

vi.mock('~/lib/navigation/document-title', () => ({
	DocumentTitle: () => null,
}));
vi.mock('~/lib/hooks/use-hydrated', () => ({ useHydrated: () => true }));

vi.mock('~/lib/api-client/client-manager', () => ({
	createClient: () => ({
		auth: {
			redirectCode: {
				get: () => Promise.resolve({ redirectCode: 'staff' }),
			},
		},
	}),
	getSessionTokensFromBrowser: () => mocks.tokens,
}));

vi.mock('~/layouts/auth-layout', () => ({
	AuthLayout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('~/layouts/marketing-layout', () => ({
	MarketingLayout: ({ children }: { children: ReactNode }) => (
		<div>{children}</div>
	),
}));
vi.mock('~/layouts/authed-layout', () => ({
	AuthedLayout: ({ children }: { children: ReactNode }) => (
		<div data-testid="authed-layout-stub">{children}</div>
	),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { RoutedShell } from './__root';

afterEach(() => {
	cleanup();
	mocks.matches = [];
});

describe('surface-redirect-code query refocus invariant (BUG-1, #1059)', () => {
	test('the declaration configures the redirect-code query so a tab refocus never refetches it', () => {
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

	// Call-site options are spread LAST by kit, so a `refetchOnWindowFocus:
	// true` at the shell would override the leaf and the declaration test
	// above would stay green: read what the real shell registered.
	test('the shell does not override the declaration at its call site', () => {
		mocks.matches = [
			{ routeId: '__root__', pathname: '/' },
			{ routeId: '/_authed-layout', pathname: '/' },
			{
				pathname: '/staff/staff-users',
				routeId: '/_authed-layout/staff/staff-users',
			},
		];
		const queryClient = new QueryClient();

		render(
			<QueryClientProvider client={queryClient}>
				<RoutedShell>
					<div />
				</RoutedShell>
			</QueryClientProvider>,
		);

		const registered = queryClient.getQueryCache().find({
			queryKey: authSurfaceApi.surfaceRedirectCode.getKey('staff'),
			exact: true,
		})?.observers[0]?.options;
		expect(registered?.refetchOnWindowFocus).toBe(false);
		expect(registered?.staleTime).toBe(Infinity);
		expect(registered?.retry).toBe(false);
	});
});
