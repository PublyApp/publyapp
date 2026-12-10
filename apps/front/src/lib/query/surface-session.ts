import { router } from 'react-query-kit';
import {
	createClient,
	getSessionTokensFromBrowser,
} from '~/lib/api-client/client-manager';
import { ServerFailure, throwServerFailure } from '~/lib/server/server-failure';
import {
	determineSessionToken,
	type SessionSurface,
} from '~/lib/session/session-scope';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import { REDIRECT_CODE } from '@org/shared-ts/lib/constants';
import { withSessionValidationTimeout } from '@org/shared-ts/lib/session-validation';

const parseRedirectCode = async (
	token: string,
	signal: AbortSignal,
): Promise<string | null> => {
	const client = createClient({ getSessionToken: () => token, signal });
	try {
		const result = await client.auth.redirectCode.get();

		if (result?.redirectCode === REDIRECT_CODE.UNAUTHORIZED) {
			throw new ServerFailure({
				responseStatusCode: 403,
				status: 403,
				title: 'Forbidden',
				detail: 'User has no accessible scope.',
			});
		}

		return result?.redirectCode ?? null;
	} catch (error: unknown) {
		const failure = toApiFailure(error);
		if (failure.kind === 'network' || failure.kind === 'abort') {
			throw error;
		}
		return throwServerFailure(error, 'failed to resolve redirect code');
	}
};

/** The root shell passes `meta: { pathname }`: the pathname decides which of
 * the browser's session tokens belongs to the request, but it is NOT part of
 * the key (one cache entry per surface, see `authSurfaceApi`). */
const readPathname = (meta: Record<string, unknown> | undefined): string => {
	const pathname = meta?.pathname;
	if (typeof pathname !== 'string') {
		throw new Error('surface session query needs meta.pathname');
	}
	return pathname;
};

/**
 * The redirect code the browser's session token resolves to, one entry per
 * session SURFACE (`variables`) — deliberately not keyed by route exactness:
 * an unknown authed-prefix path must read the session a previous exact route
 * already validated. Session-stable: login/logout invalidate explicitly, so
 * the entry never refetches on focus/mount and is never garbage-collected
 * (PR #997 round 6).
 *
 * Root session gate: a route-loader hover must never run session validation,
 * so the shell's call carries `// preload-exempt` (PR #997).
 *
 * HOOK-ONLY: the fetcher needs `meta.pathname`, which `getOptions` /
 * `getFetchOptions` / `fetchQuery` never set (it throws without it). Never
 * preload or `fetchQuery` this leaf.
 */
export const authSurfaceApi = router(['front', 'auth'], {
	surfaceRedirectCode: router.query<string | null, SessionSurface>({
		fetcher: async (_surface, { signal, meta }) => {
			const tokens = getSessionTokensFromBrowser();
			const resolved = determineSessionToken(tokens, readPathname(meta));
			const token = resolved.token;

			if (!token) {
				// A TanStack Query v5 queryFn must never resolve to `undefined`
				// (it rejects with "Query data cannot be undefined"). Unreachable on
				// authed routes: beforeLoad redirects away earlier without a token.
				return null;
			}

			return withSessionValidationTimeout(
				(validationSignal) => parseRedirectCode(token, validationSignal),
				signal,
			);
		},
		retry: false,
		refetchOnMount: false,
		refetchOnWindowFocus: false,
		staleTime: Infinity,
		gcTime: Infinity,
	}),
});
