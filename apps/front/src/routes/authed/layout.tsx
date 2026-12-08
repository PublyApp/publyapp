import { IconAlertCircle, IconLoader2 } from '@tabler/icons-react';
import {
	createFileRoute,
	Outlet,
	redirect,
	useLocation,
	useNavigate,
} from '@tanstack/react-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { AppErrorView } from '~/components/error-views/AppErrorView';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { View403 } from '~/components/error-views/View403';
import { View404 } from '~/components/error-views/View404';
import { getSessionTokensFromBrowser } from '~/lib/api-client/client-manager';
import {
	hasExactAuthedRouteMatch,
	isTenantPortalPath,
} from '~/lib/navigation/route-shell';
import {
	determineSessionToken,
	getSessionSurface,
} from '~/lib/session/session-scope';
import { useSessionSurfaceValidation } from '~/lib/session/session-surface-recovery-context';

import { REDIRECT_CODE } from '@org/shared-ts/lib/constants';
import { buildLoginRedirectSearch } from '@org/shared-ts/lib/login-redirect-search';
import { selectToken } from '@org/shared-ts/lib/session/parse';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { getFailureStatus } from './_api-problem-status';
import { AuthedLayoutErrorBoundary } from './_layout-error-boundary';
import { AuthedRouteContentSkeleton } from './_route-content-skeleton';
import { AuthedRoutePendingSkeleton } from './_route-pending-skeleton';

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

type SurfaceValidationErrorProps = {
	error: unknown;
	onRetry: () => void;
};

const SurfaceValidationError = ({
	error,
	onRetry,
}: SurfaceValidationErrorProps) => {
	const { t } = useTranslation('common');
	const status = getFailureStatus(error);

	if (shouldLogoutForFailure(error)) {
		return <LogoutRedirect />;
	}
	if (status === 403) {
		return <View403 />;
	}
	if (status === 404) {
		return <View404 />;
	}
	return (
		<AppErrorView
			icon={<IconAlertCircle aria-hidden="true" className="size-7" />}
			code={t('error-500-code')}
			title={t('error-500-title')}
			description={t('error-500-description')}
			onRetry={onRetry}
		/>
	);
};

const AuthedRouteLoading = ({ pathname }: { pathname: string }) => {
	// Only the exact `/tenant` portal root renders bare (RoutedShell
	// bypasses the AppShell for it — see `isTenantPortalPath` in
	// route-shell), so its loading surface is a full-viewport centered
	// loader. Tenant CHILD paths mount inside the AppShell and get the
	// normal AppShell-shaped content skeleton.
	if (isTenantPortalPath(pathname)) {
		return (
			<div className="flex min-h-svh items-center justify-center">
				<IconLoader2
					aria-hidden="true"
					className="size-8 animate-spin text-muted-foreground"
				/>
			</div>
		);
	}

	return <AuthedRouteContentSkeleton />;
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
