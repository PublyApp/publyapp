import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import QueryDisplay from '~/components/query-display';
import { useRowSelection } from '~/components/table/use-row-selection';
import {
	buildTableApiVariables,
	useFreezeSearchOnSelection,
	useTableController,
} from '~/components/table/use-table-controller';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import {
	preloadRouteQueries,
	type RouteQuerySpecEntry,
} from '~/lib/query/route-preload';
import {
	staffTenantInvitationsQueryOptions,
	type StaffTenantInvitationRow,
	toStaffTenantInvitationRows,
	useRevokeStaffTenantInvitationMutation,
	useStaffTenantInvitationsQuery,
} from '~/lib/query/staff-tenant-invitations';
import {
	invalidateAllStaffTenantScopes,
	selectStaffTenantCrumbName,
	staffTenantCrumbQuery,
	staffTenantDetailsQueryOptions,
	toStaffTenantDetails,
	useStaffTenantDetailsQuery,
} from '~/lib/query/staff-tenants';
import { useTableSearchNavigate } from '~/lib/url-state/use-table-search-navigate';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { createTenantInvitationColumns } from './_invitation-columns';
import { buildInvitationsFilterState } from './_invitations-filter-state';
import { InvitationsPageHeader } from './_invitations-page-header';
import {
	type InvitationRouteSearchParams,
	parseInvitationRouteSearchParams,
	serializeInvitationRouteSearchParams,
} from './_invitations-route-search';
import { TenantInvitationsSelectionExport } from './_invitations-selection-export';
import { InvitationsTable } from './_invitations-table';
import { InviteTenantUserDrawerHost } from './_invite-user-drawer-host';
import { inviteRolesQuery } from './_queries';
import {
	TenantDetailsError,
	TenantDetailsIncomplete,
	TenantDetailsLoading,
	TenantDetailsPageShell,
} from './_tenant-details-shell';

const DEFAULT_SORT = { id: 'created_at', order: 'desc' as const };
const DEFAULT_SIZE = 100;

/** The page's queries, declared once: the loader warms them and the page reads
 * the same variables. The cursor lives in React state, so the loader warms the
 * first page (decision 4). */
const tenantInvitationsQueries = ({
	tenantId,
	search,
}: {
	tenantId: string;
	search: InvitationRouteSearchParams;
}) => {
	const { q, sortId, sortOrder, size } = buildTableApiVariables(
		search,
		DEFAULT_SORT,
		DEFAULT_SIZE,
	);
	const details = {
		options: staffTenantDetailsQueryOptions,
		variables: { tenantId },
	};
	const invitations = {
		options: staffTenantInvitationsQueryOptions,
		variables: { tenantId, q, status: search.status, sortId, sortOrder, size },
	};
	const roles = inviteRolesQuery(tenantId);

	// The role picker lives in the invite drawer, which only mounts on
	// `?invite=1`: without it the page never reads the roles query.
	const spec: Record<string, RouteQuerySpecEntry> =
		search.invite === 1
			? { details, invitations, roles }
			: { details, invitations };

	return { details, invitations, spec };
};

const StaffTenantInvitationsPage = () => {
	const { tenantId } = Route.useParams();
	const navigate = Route.useNavigate();
	const search = parseInvitationRouteSearchParams(
		Route.useSearch() as Record<string, unknown>,
	);
	const queryClient = useQueryClient();
	const { i18n, t } = useTranslation('common');
	const [shouldRedirectToLogout, setShouldRedirectToLogout] = useState(false);
	const [pendingRevokeRowId, setPendingRevokeRowId] = useState<string | null>(
		null,
	);
	const isInviteDrawerOpen = search.invite === 1;

	const onSearchChange = useTableSearchNavigate(
		(navigateOptions: {
			search: ReturnType<typeof serializeInvitationRouteSearchParams>;
			replace: boolean;
		}) => void navigate(navigateOptions),
		search,
		(next) =>
			serializeInvitationRouteSearchParams({ ...next, invite: search.invite }),
	);

	const setInviteDrawerOpen = (isOpen: boolean): void => {
		void navigate({
			search: serializeInvitationRouteSearchParams({
				...search,
				invite: isOpen ? 1 : undefined,
			}),
			replace: true,
		});
	};

	const controller = useTableController({
		search,
		onSearchChange,
		defaultSort: DEFAULT_SORT,
		defaultSize: DEFAULT_SIZE,
		cursorResetKey: `${tenantId}:${search.status ?? ''}`,
	});
	const hasActiveSearch = Boolean(controller.search.committed || search.status);
	const queries = tenantInvitationsQueries({ tenantId, search });
	const detailsQuery = useStaffTenantDetailsQuery(queries.details.variables, {
		enabled: tenantId.length > 0,
	});
	const revokeInvitation = useRevokeStaffTenantInvitationMutation();
	const invitationsQuery = useStaffTenantInvitationsQuery(
		{
			...queries.invitations.variables,
			// The cursor lives in React state: the loader warms the first page.
			cursor: controller.apiVariables.cursor,
		},
		{
			enabled: tenantId.length > 0,
		},
	);

	// Plain functions + unwrapped columns: the React Compiler caches each per
	// value, and the manual useCallback/useMemo chain triggered preserve-memo
	// diagnostics that skipped optimizing this component.
	const handleRevoke = async (row: StaffTenantInvitationRow): Promise<void> => {
		await revokeTenantInvitation({
			tenantId,
			invitationId: row.id,
			mutation: revokeInvitation,
			queryClient,
			onSessionExpired: () => setShouldRedirectToLogout(true),
		}).finally(() => setPendingRevokeRowId(null));
	};

	const promptRevoke = (row: StaffTenantInvitationRow) => {
		setPendingRevokeRowId(row.id);
	};

	const columns = createTenantInvitationColumns({
		locale: i18n.language,
		t,
		isRevokePending: revokeInvitation.isPending,
		onRevoke: promptRevoke,
	});

	const rows = toStaffTenantInvitationRows(invitationsQuery.data?.data);
	const selection = useRowSelection(rows.map((row) => row.id));
	const filters = buildInvitationsFilterState({
		search,
		t,
		applySearch: onSearchChange,
		selection,
	});

	// tenants-r6-F2 (mirrors invitations/index.tsx, staff-users.tsx,
	// roles.tsx): freeze the selection target set — cancel a pending
	// search commit the moment selection mode starts; the status
	// filter triggers are disabled for the same reason.
	const { resetDraftToCommitted } = controller.search;
	useFreezeSearchOnSelection(selection.isSelectionMode, resetDraftToCommitted);

	if (shouldRedirectToLogout) {
		return <LogoutRedirect />;
	}

	// Hoisted so the fatal-error gates read plain locals, not query flags —
	// QueryDisplay owns the loading/error/data rendering below.
	const detailsError = detailsQuery.error;
	if (detailsError !== null && shouldLogoutForFailure(detailsError)) {
		return <LogoutRedirect />;
	}

	const invitationsError = invitationsQuery.error;
	if (invitationsError !== null && shouldLogoutForFailure(invitationsError)) {
		return <LogoutRedirect />;
	}

	const renderTenantMissingSlot = (
		<TenantDetailsIncomplete
			onRetry={() => void detailsQuery.refetch()}
			testId="staff-tenant-details-error"
		/>
	);

	return (
		<QueryDisplay
			query={detailsQuery}
			LoadingSlot={<TenantDetailsLoading />}
			ErrorSlot={
				<TenantDetailsError
					error={detailsError}
					onRetry={() => void detailsQuery.refetch()}
				/>
			}
		>
			{() => {
				const tenant = toStaffTenantDetails(detailsQuery.data);
				if (!tenant) {
					return renderTenantMissingSlot;
				}

				return (
					<TenantDetailsPageShell
						tenant={tenant}
						activeSection="invitations"
						testId="staff-tenant-invitations-page"
						bodyScroll="contained"
					>
						<InvitationsPageHeader
							tenant={tenant}
							onInvite={() => setInviteDrawerOpen(true)}
						/>

						<ConfirmDialog
							isOpen={pendingRevokeRowId !== null}
							title={t('revoke-invitation')}
							description={t('revoke-invitation-confirm-description')}
							confirmLabel={t('revoke')}
							isPending={revokeInvitation.isPending}
							onConfirm={() => {
								const row = rows.find((r) => r.id === pendingRevokeRowId);
								if (row) {
									void handleRevoke(row);
								}
							}}
							onOpenChange={(isOpen) => {
								if (!isOpen) {
									setPendingRevokeRowId(null);
								}
							}}
						/>

						<InvitationsTable
							columns={columns}
							rows={rows}
							query={invitationsQuery}
							controller={controller}
							hasActiveSearch={hasActiveSearch}
							filters={filters}
							onInvite={() => setInviteDrawerOpen(true)}
							t={t}
						/>

						{/* #838: meaningful selected-row action — client-side CSV of the
				selected visible invitations (no tenant bulk endpoints exist;
				bulk revoke is explicitly out of scope for this issue). */}
						<TenantInvitationsSelectionExport
							rows={rows}
							selection={selection}
						/>

						<InviteTenantUserDrawerHost
							tenantId={tenantId}
							isOpen={isInviteDrawerOpen}
							onOpenChange={setInviteDrawerOpen}
							onSessionExpired={() => setShouldRedirectToLogout(true)}
						/>
					</TenantDetailsPageShell>
				);
			}}
		</QueryDisplay>
	);
};

/** A revoke clears the pending row whatever the outcome; a 401 logs out. */
const revokeTenantInvitation = async ({
	tenantId,
	invitationId,
	mutation,
	queryClient,
	onSessionExpired,
}: {
	tenantId: string;
	invitationId: string;
	mutation: ReturnType<typeof useRevokeStaffTenantInvitationMutation>;
	queryClient: QueryClient;
	onSessionExpired: () => void;
}): Promise<void> => {
	try {
		await mutation.mutateAsync({ tenantId, invitationId });
		await invalidateAllStaffTenantScopes(queryClient);
	} catch (error) {
		if (shouldLogoutForFailure(error)) {
			onSessionExpired();
		}
	}
};

export const Route = createFileRoute(
	'/_authed-layout/staff/tenants/$tenantId/invitations',
)({
	staticData: {
		crumbs: (params) => [
			{ kind: 'label', labelKey: 'nav-tenants', to: '/staff/tenants' },
			{
				kind: 'entity',
				to: `/staff/tenants/${params.tenantId}`,
				query: staffTenantCrumbQuery,
				select: selectStaffTenantCrumbName,
			},
			{ kind: 'label', labelKey: 'common:invitations' },
		],
	},
	validateSearch: (search) =>
		serializeInvitationRouteSearchParams(
			parseInvitationRouteSearchParams(search as Record<string, unknown>),
		),
	loaderDeps: ({ search }) => search,
	loader: ({ context, deps, params }) => {
		preloadRouteQueries(
			context.queryClient,
			tenantInvitationsQueries({
				tenantId: params.tenantId,
				search: parseInvitationRouteSearchParams(
					deps as Record<string, unknown>,
				),
			}).spec,
		);
	},
	component: StaffTenantInvitationsPage,
});
