import {
	createFileRoute,
	Outlet,
	redirect,
	useLocation,
	useNavigate,
} from '@tanstack/react-router';
import { useEffect } from 'react';
import { View404 } from '~/components/error-views/View404';
import { getSessionTokensFromBrowser } from '~/lib/api-client/client-manager';
import { hasExactAuthedRouteMatch } from '~/lib/navigation/route-shell';
import {
	determineSessionToken,
	getSessionSurface,
} from '~/lib/session/session-scope';
import { useSessionSurfaceValidation } from '~/lib/session/session-surface-recovery-context';

import { REDIRECT_CODE } from '@org/shared-ts/lib/constants';
import { buildLoginRedirectSearch } from '@org/shared-ts/lib/login-redirect-search';
import { selectToken } from '@org/shared-ts/lib/session/parse';

import { AuthedLayoutErrorBoundary } from './_layout-error-boundary';
import { AuthedRouteLoading } from './_route-loading';
import { AuthedRoutePendingSkeleton } from './_route-pending-skeleton';
import { SurfaceValidationError } from './_surface-validation-error';

const STAFF_PATH = '/staff';
const TENANT_PATH = '/tenant';

type SurfaceScope = ReturnType<typeof getSessionSurface>;

/** Where a session whose validated surface disagrees with the URL surface
 * must go; null when they agree. One rule feeds both the redirect and the
 * neutral skeleton shown while it happens. */
const surfaceRedirectTarget = (
	surface: SurfaceScope,
	data: string,
): string | null => {
	if (surface === 'staff' && data !== REDIRECT_CODE.STAFF) {
		return TENANT_PATH;
	}
	if (surface === 'tenant' && data === REDIRECT_CODE.STAFF) {
		return STAFF_PATH;
	}
	return null;
};

const useSurfaceMismatchRedirect = (
	surface: SurfaceScope,
	data: string | null | undefined,
	hasQueryError: boolean,
): boolean => {
	const navigate = useNavigate();
	const target =
		hasQueryError || data == null ? null : surfaceRedirectTarget(surface, data);

	useEffect(() => {
		if (target !== null) {
			void navigate({ to: target, replace: true });
		}
	}, [target, navigate]);

	return target !== null;
};

const AuthedRouteLayout = () => {
	const location = useLocation();
	const pathname = location.pathname ?? '';
	const query = useSessionSurfaceValidation();
	const hasQueryError = query.isError && Boolean(query.error);
	const isSurfaceMismatch = useSurfaceMismatchRedirect(
		getSessionSurface(pathname),
		query.data,
		hasQueryError,
	);

	if (hasQueryError) {
		return (
			<SurfaceValidationError
				error={query.error}
				onRetry={() => {
					void query.refetch();
				}}
			/>
		);
	}

	if (query.isLoading) {
		return <AuthedRouteLoading pathname={pathname} />;
	}

	if (isSurfaceMismatch) {
		// Keep route content neutral while RoutedShell preserves the committed
		// surface shell for the navigate({ to: TENANT_PATH | STAFF_PATH })
		// round trip triggered by the effect in `useSurfaceMismatchRedirect`.
		return <AuthedRoutePendingSkeleton />;
	}

	return <Outlet />;
};

export const Route = createFileRoute('/_authed-layout')({
	staticData: { crumbs: 'shell' },
	ssr: false,
	beforeLoad: async ({ location, matches }) => {
		if (typeof document === 'undefined') {
			return;
		}

		// This pathless layout also matches unknown paths under an authed
		// prefix (e.g. /staff/not-a-route) — the root already declines to
		// treat those as an authenticated route (see `resolveRootContext` in
		// __root.tsx), but this route's own beforeLoad used to run the
		// session-token redirect logic below regardless, so a signed-out
		// visitor or a stale/cross-scope cookie holder got redirected to
		// /login or /tenant instead of seeing the genuine 404 (PR #997
		// finding 1). Applying the same exact-match guard here keeps that
		// redirect logic scoped to real authenticated routes only.
		if (!hasExactAuthedRouteMatch(matches, location.pathname ?? '/')) {
			return;
		}

		const tokens = getSessionTokensFromBrowser();
		const pathname = location.pathname ?? '';
		const { redirectPath, token } = determineSessionToken(tokens, pathname);

		if (!token && redirectPath) {
			throw redirect({ to: redirectPath });
		}

		if (!token) {
			throw redirect({
				to: '/login',
				search: buildLoginRedirectSearch({
					hadSession: Boolean(
						tokens.staffToken || selectToken(tokens, 'tenant'),
					),
					returnTo: `${pathname}${location.searchStr ?? ''}`,
				}),
			});
		}
	},
	pendingComponent: AuthedRoutePendingSkeleton,
	errorComponent: AuthedLayoutErrorBoundary,
	notFoundComponent: () => <View404 />,
	component: AuthedRouteLayout,
});
