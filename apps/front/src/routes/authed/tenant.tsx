import { useQueryClient } from '@tanstack/react-query';
import {
	createFileRoute,
	Navigate,
	Outlet,
	useNavigate,
	useRouterState,
} from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { NeutralAuthedShell } from '~/components/app-shell/neutral-authed-shell';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import QueryDisplay from '~/components/query-display';
import { SimpleLayout } from '~/layouts/simple-layout';
import { useSelectedTenantId } from '~/lib/hooks/use-selected-tenant-id';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	resolveWorkspaceTenant,
	tenantsForPickerApi,
	useTenantsForPickerQuery,
	type TenantsForPickerData,
	type TenantForPickerRow,
} from '~/lib/query/tenants-for-picker';
import {
	applyOrganisationSwitch,
	dropOrganisationQueries,
	goToOrganisation,
} from '~/lib/session/organisation-switch';
import { pinTabTenantId } from '~/lib/session/selected-tenant-storage';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { AuthedRouteContentSkeleton } from './_route-content-skeleton';
import { OrganisationSwitcher } from './tenant/_organisation-switcher';
import {
	TenantPortalEmptyState,
	TenantPortalErrorState,
	TenantPortalLoadingState,
} from './tenant/_tenant-picker-states';
import { TenantPortalPickerView } from './tenant/_tenant-picker-view';

/** The layout's only query, tenant-independent: the loader warms the picker that
 * `resolveWorkspaceTenantIdFromCache` reads for every child hover. */
const tenantPortalQueries = () => ({
	picker: { options: tenantsForPickerApi.list, variables: undefined },
});

/**
 * Non-JSX resolver adapter: keeps the `isSuccess` branch outside the portal
 * component so the query-state render contract stays in `QueryDisplay`.
 * `undefined` data (pre-resolution) resolves to no workspace, exactly like
 * the previous inline ternary.
 */
const resolveWorkspaceTenantWhenLoaded = (
	data: TenantsForPickerData | undefined,
	selectedTenantId: string | null,
): TenantForPickerRow | undefined =>
	data ? resolveWorkspaceTenant(data, selectedTenantId) : undefined;

/**
 * Neutral content skeleton shown while an unresolved `/tenant/*` child path
 * waits for the picker query to settle. Declared once as an element (not a
 * component) so passing it to `QueryDisplay` never remounts anything.
 */
const childRedirectingSurface = (
	<div data-testid="tenant-portal-redirecting">
		<AuthedRouteContentSkeleton />
	</div>
);

/**
 * The tenant workspace shell: rendered by the resolved branch of
 * `TenantPortalRoute` for every `/tenant/*` CHILD path — the `/tenant` root
 * itself is the bare SimpleLayout picker and never hosts this shell. Child
 * paths mount inside the platform AppShell (rail + topbar + user menu, which
 * own navigation and logout), so the shell contributes only the tenant
 * identity the shared chrome cannot know — the resolved tenant's name and
 * code — and the child route. Deliberately no `<main>` (the AppShell owns
 * the landmark), no full-viewport height, no logout button: one nav layer
 * and one logout affordance per tenant route.
 */
const TenantWorkspaceShell = ({ tenant }: { tenant: TenantForPickerRow }) => {
	// Fixes this tab on the workspace it shows: another tab's choice, or a
	// second organisation joined later, never moves it.
	const queryClient = useQueryClient();
	const shownTenantId = useRef(tenant.id);
	useEffect(() => {
		pinTabTenantId(tenant.id);
		if (shownTenantId.current !== tenant.id) {
			// Its pages are gone: nothing read for the one left stays cached.
			dropOrganisationQueries(queryClient, shownTenantId.current);
			shownTenantId.current = tenant.id;
		}
	}, [tenant.id, queryClient]);

	return (
		<div className="flex min-w-0 flex-col" data-testid="tenant-workspace-shell">
			<div className="border-b border-border pb-4">
				<OrganisationSwitcher tenant={tenant} />
			</div>
			<div className="mx-auto mt-6 w-full min-w-0 max-w-5xl">
				{/* Keyed by organisation: if the one shown changes (access lost,
				    so another is left), the page starts afresh and nothing typed
				    for one organisation can be saved into the next. */}
				<Outlet key={tenant.id} />
			</div>
		</div>
	);
};

const TenantPortalRoute = () => {
	const query = useTenantsForPickerQuery();
	// Branch decisions read the COMMITTED location (`resolvedLocation`), never
	// the in-flight one: during a pending navigation the router already
	// exposes the TARGET path through `state.location` while this route is
	// still mounted (the location store updates before loaders resolve).
	// Branching on that flipped path made a logging-out portal re-render into
	// the unresolved-child branch mid-flight and mount a fresh
	// `<Navigate to="/tenant">` that cancelled the in-flight `/login`
	// navigation — the lazy auth chunk request aborted (status -1), the
	// `navigate()` promise never settled, `queryClient.clear()` never ran, and
	// the picker froze with a permanently disabled Log out button
	// (front-e2e "logging out from the picker returns to login"; surfaced by
	// bot PR #1236's @tanstack/react-router 1.170.16 → 1.170.31 /
	// router-core 1.171.13 → 1.171.26 load-pipeline rewrite, whose mid-flight
	// location exposure older cores did not deliver to still-mounted routes).
	// `resolvedLocation` only advances when a navigation commits, so
	// render-phase redirects can only ever be emitted by a surface that is
	// actually live. The `??` fallback covers first render/SSR, where no
	// navigation has committed yet.
	const pathname = useRouterState({
		select: (state) =>
			state.resolvedLocation?.pathname ?? state.location.pathname,
	});
	// Persisted UI preference read through `useSyncExternalStore`: server and
	// hydration share the stable `null` snapshot, then the store value applies
	// after mount (react-doctor/no-hydration-branch-on-browser-global).
	const [liveTenantId] = useSelectedTenantId();
	const navigate = useNavigate();
	// While a navigation loads, the page on screen keeps the organisation it
	// was drawn for: a chosen organisation shows with the page it leads to, not
	// under the page being left.
	const isNavigating = useRouterState({
		select: (state) => state.status === 'pending',
	});
	const [settledTenantId, setSettledTenantId] = useState(liveTenantId);
	if (!isNavigating && settledTenantId !== liveTenantId) {
		setSettledTenantId(liveTenantId);
	}
	const selectedTenantId = isNavigating ? settledTenantId : liveTenantId;
	const isTenantRoot = pathname.replace(/\/+$/, '') === '/tenant';
	const resolvedTenant = resolveWorkspaceTenantWhenLoaded(
		query.data,
		selectedTenantId,
	);
	const isResolvedToWorkspace = resolvedTenant !== undefined;

	// Hoisted so the fatal-error gate reads a plain local, not a query flag —
	// QueryDisplay owns state rendering below. `shouldLogoutForFailure` only
	// recognises problem+json failures, so a settled success (error ===
	// undefined) never trips this gate.
	const queryError = query.error;
	if (
		queryError !== null &&
		queryError !== undefined &&
		shouldLogoutForFailure(queryError)
	) {
		return <LogoutRedirect />;
	}

	if (isResolvedToWorkspace) {
		if (isTenantRoot) {
			// Once a workspace resolves, bounce to the first section — the same
			// shape as `/staff` -> `/staff/staff-users`. Declared in JSX so the
			// redirect can never land a frame late
			// (react-doctor/no-event-handler) and renders identically on the
			// server and during hydration
			// (react-doctor/no-hydration-branch-on-browser-global). The root
			// has no shell of its own, so the redirect draws the frame of the
			// page it leads to.
			return (
				<div data-testid="tenant-portal-redirecting">
					<Navigate to="/tenant/account" replace />
					<NeutralAuthedShell pathname="/tenant/account">
						<AuthedRouteContentSkeleton />
					</NeutralAuthedShell>
				</div>
			);
		}

		return <TenantWorkspaceShell tenant={resolvedTenant} />;
	}

	if (isTenantRoot) {
		return (
			<SimpleLayout>
				<QueryDisplay
					query={query}
					LoadingSlot={TenantPortalLoadingState}
					ErrorSlot={TenantPortalErrorState}
				>
					{({ data }) =>
						data.totalCount === 0 ? (
							// #258: same surface for both empty situations, but the
							// all-deleted case must explain itself and offer an action.
							<TenantPortalEmptyState
								hasDeletedTenants={data.hasDeletedTenants}
							/>
						) : (
							<TenantPortalPickerView
								data={data}
								onSelect={(tenantId) => {
									void goToOrganisation(navigate, tenantId, { replace: true });
								}}
							/>
						)
					}
				</QueryDisplay>
			</SimpleLayout>
		);
	}

	// Unresolved child path: once the picker query settles without a
	// resolvable workspace, redirect to `/tenant`, where the bare picker is
	// the single unresolved surface. `QueryDisplay` owns every query state:
	// pending keeps the neutral skeleton (never the picker itself, which would
	// nest SimpleLayout inside the AppShell); error, empty catalog, and a
	// loaded list that fails to resolve the persisted preference all declare
	// the same redirect in JSX. Nothing here branches on query-state booleans
	// or browser-only values, so server and hydration render identically.
	return (
		<QueryDisplay
			query={query}
			LoadingSlot={childRedirectingSurface}
			ErrorSlot={<Navigate to="/tenant" replace />}
			EmptySlot={<Navigate to="/tenant" replace />}
		>
			{() => <Navigate to="/tenant" replace />}
		</QueryDisplay>
	);
};

export const Route = createFileRoute('/_authed-layout/tenant')({
	// `/tenant` is the bare portal root: a redirect-only stub that never
	// renders chrome itself (the picker is a SimpleLayout surface with no
	// AppShell — see `isTenantPortalPath` in `route-shell.ts`), and once a
	// workspace resolves it bounces to `/tenant/account`, mirroring
	// `/staff` -> `/staff/staff-users`. Every `/tenant/*` CHILD path renders
	// inside the AppShell; an unresolved child redirects back to `/tenant`
	// so the bare picker stays the single unresolved surface.
	// `settings`: the app-shell needs-reconnect banner renders on every tenant route.
	staticData: { crumbs: () => [], i18nNamespaces: ['settings'] },
	// A chosen organisation applies here, once the navigation is allowed.
	beforeLoad: ({ location, preload }) =>
		applyOrganisationSwitch({ state: location.state, preload }),
	loader: ({ context }) => {
		preloadRouteQueries(context.queryClient, tenantPortalQueries());
	},
	component: TenantPortalRoute,
});
