import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { createRouter } from '@tanstack/react-router';
import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query';
import { mintCspNonce } from '~/lib/csp-nonce';
import { displayMutationFeedback } from '~/lib/mutation-feedback/mutation-toast';
import {
	restoreShellScrollWhileLoading,
	shellScrollOptions,
} from '~/lib/navigation/shell-scroll';
import { triggerSessionInvalidated } from '~/lib/session/session-invalidation-channel';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import { logger, toLogError } from '@org/shared-ts/lib/logger';
import {
	resolveMutationFailureIntent,
	resolveMutationSuccessIntent,
} from '@org/shared-ts/lib/mutation-feedback/policy';
import type {
	MutationFailureFeedback,
	MutationSuccessFeedback,
} from '@org/shared-ts/lib/mutation-feedback/types';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { routeTree } from './routeTree.gen';

// A tab refocus triggers TanStack Query's `refetchOnWindowFocus` for every
// mounted query whose data is stale. With the library default (staleTime: 0)
// that means every single mounted query on the page, every time — a request
// stampede on every alt-tab back to the app. 30s keeps focus-triggered
// revalidation for genuinely idle-too-long data while collapsing the common
// case (glance away, glance back) into a no-op.
const DEFAULT_QUERY_STALE_TIME_MS = 30_000;

export const isAuthedSurfacePath = (pathname: string): boolean =>
	pathname.startsWith('/staff') || pathname.startsWith('/tenant');

/**
 * TanStack Query v5 defaults every query to 3 retries with exponential
 * backoff. Left unset, a 401 (or any deterministic 4xx) costs 3 extra
 * unauthenticated requests and ~7s of delay before the central backstop
 * (`handleAuthedQueryError`) even fires, since `QueryCache.onError` only
 * runs once retries are exhausted (shell r2-F2). A 4xx is never going to
 * succeed on retry, so it never gets one; anything else (network blip, a
 * transient 5xx) gets exactly one.
 */
export const shouldRetryQuery = (
	failureCount: number,
	error: unknown,
): boolean => {
	const failure = toApiFailure(error);
	const status =
		failure.kind === 'problem' || failure.kind === 'validation'
			? failure.status
			: undefined;

	if (status !== undefined && status >= 400 && status < 500) {
		return false;
	}

	return failureCount < 1;
};

/**
 * Backstop source shape shared by `Query`/`Mutation` — both expose a `.meta`
 * getter that mirrors their options' `meta`.
 */
type MutationHandlerMeta = MutationFailureFeedback & {
	successMessage?: string;
	showSuccessToast?: boolean;
	silentSuccess?: boolean;
};

type MutationHandlerSource = {
	meta?: MutationHandlerMeta;
};

/**
 * Backstop source shape shared by `Query`/`Mutation` — both expose a `.meta`
 * getter that mirrors their options' `meta`. `getObserversCount` exists on
 * `Query` only; a `Mutation` has no observers.
 */
type AuthedErrorBackstopSource = {
	meta?: MutationHandlerMeta & { routePreload?: boolean };
	getObserversCount?: () => number;
};

const displayNonSilentMutationIntent = (
	intent: Parameters<typeof displayMutationFeedback>[0],
): void => {
	if (intent.kind === 'silent') {
		return;
	}

	void displayMutationFeedback(intent).catch((error: unknown) => {
		logger.error('[Mutation Toast Handler Error]', {
			error: toLogError(error),
		});
	});
};

/**
 * Central 401→logout backstop (shell-F6): the per-route `shouldLogoutForFailure`
 * guards sprinkled across ~50 call sites are easy to forget on a new page
 * (the tenant picker already had), so this catches every authed-surface
 * query/mutation 401 in one place, regardless of whether the page also has
 * its own guard.
 *
 * Ownership is decided from the `Query`/`Mutation` passed in, not just the
 * pathname at callback time (shell-r6-F2): a query/mutation started on the
 * auth surface (e.g. `accept-invitation.tsx`'s current-user check, opted out
 * via `meta.skipAuthedErrorBackstop`) can still resolve its 401 AFTER a
 * cross-tab login has already navigated this tab to `/staff`/`/tenant` — at
 * that point `window.location.pathname` alone can no longer tell an expected
 * auth-surface 401 apart from a genuine authed-surface one, and clearing a
 * newly established session on that stale response is the exact bug this
 * opt-out closes. The pathname check remains the fallback for every query/
 * mutation that does NOT explicitly opt out.
 */
export const handleAuthedQueryError = (
	error: unknown,
	source?: AuthedErrorBackstopSource,
): void => {
	if (source?.meta?.skipAuthedErrorBackstop) {
		return;
	}

	// A route preload is speculative (spec §8): a 401 it earns while NOTHING
	// renders the query must not clear the session. The click still does. The
	// marker alone cannot decide: a click that lands while the preload is in
	// flight reuses the preload's fetch (`Query.fetch` returns the retryer's
	// promise without replacing `options`), so `Query.meta` still carries the
	// marker when the 401 lands. The observer count is the real signal — the
	// page's `useQuery` subscribes to the same `Query`. If the response beats
	// that mount, the query settles in `error` with no data and
	// `shouldLoadOnMount` refetches with the page's own marker-free options.
	if (
		source?.meta?.routePreload === true &&
		source.getObserversCount?.() === 0
	) {
		return;
	}

	if (typeof window === 'undefined') {
		return;
	}

	if (!isAuthedSurfacePath(window.location.pathname)) {
		return;
	}

	if (shouldLogoutForFailure(error)) {
		triggerSessionInvalidated();
	}
};

export const handleMutationError = (
	error: unknown,
	source: MutationHandlerSource = {},
): void => {
	handleAuthedQueryError(error, source);

	const intent = resolveMutationFailureIntent(
		toApiFailure(error),
		source.meta ?? {},
	);
	displayNonSilentMutationIntent(intent);
};

const hasSuccessMetadata = (
	meta: MutationHandlerMeta | undefined,
): meta is MutationSuccessFeedback =>
	meta?.successMessage !== undefined ||
	meta?.showSuccessToast === true ||
	meta?.silentSuccess === true;

export const handleMutationSuccess = (
	data: unknown,
	source: MutationHandlerSource = {},
): void => {
	if (!hasSuccessMetadata(source.meta)) {
		return;
	}

	const intent = resolveMutationSuccessIntent(data, source.meta);
	displayNonSilentMutationIntent(intent);
};

// Must stay per-request: a cached router would reuse one CSP nonce across
// responses (server.ts throws when the router has none) and share one
// QueryClient between users.
export const getRouter = () => {
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: {
				staleTime: DEFAULT_QUERY_STALE_TIME_MS,
				retry: shouldRetryQuery,
			},
			// Offline, a mutation fails at once (and says so) instead of waiting
			// silently to run by itself when the network returns.
			mutations: { networkMode: 'always' },
		},
		queryCache: new QueryCache({ onError: handleAuthedQueryError }),
		mutationCache: new MutationCache({
			onError: (error, _variables, _onMutateResult, mutation) =>
				handleMutationError(error, mutation),
			onSuccess: (data, _variables, _onMutateResult, mutation) =>
				handleMutationSuccess(data, mutation),
		}),
	});
	const router = createRouter({
		routeTree,
		context: { queryClient },
		defaultPreload: 'intent',
		// Freshness belongs to TanStack Query (spec §4.2.4): a warm query cache must
		// not be re-fetched just because the router's preload cache is stale, and a
		// stale query must not be hidden by a router-side cache.
		defaultPreloadStaleTime: 0,
		...shellScrollOptions,
		// TanStack Start reads `ssr.nonce` once, while it creates the router
		// (before the request handler runs), to stamp its hydration/stream
		// scripts. The per-request nonce must therefore exist here; server.ts
		// reads it back from `router.options.ssr.nonce` for the CSP header.
		ssr: import.meta.env.SSR ? { nonce: mintCspNonce() } : undefined,
	});

	if (!import.meta.env.SSR) {
		restoreShellScrollWhileLoading(router);
	}

	setupRouterSsrQueryIntegration({
		router,
		queryClient,
	});

	return router;
};

declare module '@tanstack/react-router' {
	interface Register {
		router: ReturnType<typeof getRouter>;
	}
}
