import { useQueryClient, type QueryClient } from '@tanstack/react-query';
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
	STAFF_INVITATION_PERMISSION,
	type StaffRights,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';
import { staffPermissionsApi } from '~/lib/query/permissions-api';
import { refreshWhenInvitationChanged } from '~/lib/query/refresh-when-invitation-changed';
import {
	preloadRouteQueries,
	type RouteQuerySpecEntry,
} from '~/lib/query/route-preload';
import {
	staffTenantInvitationsApi,
	isStaffTenantInvitationRevocable,
	type StaffTenantInvitationRow,
	toStaffTenantInvitationRows,
	useRevokeStaffTenantInvitationMutation,
	useStaffTenantInvitationsQuery,
} from '~/lib/query/staff-tenant-invitations';
import {
	invalidateAllStaffTenantScopes,
	selectStaffTenantCrumbName,
	staffTenantCrumbQuery,
	staffTenantsApi,
	toStaffTenantDetails,
	useStaffTenantDetailsQuery,
} from '~/lib/query/staff-tenants';
import { useTableSearchNavigate } from '~/lib/url-state/use-table-search-navigate';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { createTenantInvitationColumns } from './_invitation-columns';
import { makeInvitationCard } from './_invitation-phone-card';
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
import { inviteRolesQuery } from './_preload-spec';
import {
	TenantDetailsError,
	TenantDetailsIncomplete,
	TenantDetailsLoading,
	TenantDetailsPageShell,
} from './_tenant-details-shell';

const DEFAULT_SORT = { id: 'created_at', order: 'desc' as const };
const DEFAULT_SIZE = 100;

/** The invite button only for a viewer who may create users of an organisation. */
const toInviteAction = (
	rights: StaffRights,
	open: () => void,
): (() => void) | undefined =>
	rights.can(STAFF_INVITATION_PERMISSION.inviteToTenant) ? open : undefined;

/** The address alone does not open the drawer for a viewer who may not invite. */
const isInviteDrawerRequested = (invite: unknown, rights: StaffRights) =>
	invite === 1 && rights.can(STAFF_INVITATION_PERMISSION.inviteToTenant);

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
	// The actions read the viewer's rights: warmed here so none appears, then goes.
	const permissions = {
		options: staffPermissionsApi.effective,
		variables: undefined,
	};
	const details = {
		options: staffTenantsApi.detail,
		variables: { tenantId },
	};
	const invitations = {
		options: staffTenantInvitationsApi.list,
		variables: { tenantId, q, status: search.status, sortId, sortOrder, size },
	};
	const roles = inviteRolesQuery(tenantId);

	// The role picker lives in the invite drawer, which only mounts on
	// `?invite=1`: without it the page never reads the roles query.
	const spec: Record<string, RouteQuerySpecEntry> =
		search.invite === 1
			? { details, invitations, permissions, roles }
			: { details, invitations, permissions };

	return { details, invitations, spec };
};

const withInviteFlag = (
	search: ReturnType<typeof parseInvitationRouteSearchParams>,
	isOpen: boolean,
) =>
	serializeInvitationRouteSearchParams({
		...search,
		invite: isOpen ? 1 : undefined,
	});

type RevokeOutcome = 'done' | 'logout';

/** Revokes one invitation; a refusal that says it changed makes the lists read it again. */
const runRevoke = async ({
	revoke,
	tenantId,
	invitationId,
	queryClient,
}: {
	revoke: ReturnType<
		typeof useRevokeStaffTenantInvitationMutation
	>['mutateAsync'];
	tenantId: string;
	invitationId: string;
	queryClient: QueryClient;
}): Promise<RevokeOutcome> => {
	try {
		await revoke({ tenantId, invitationId });
		await invalidateAllStaffTenantScopes(queryClient);
	} catch (error) {
		if (shouldLogoutForFailure(error)) {
			return 'logout';
		}
		// Read again, not awaited: offline the reads wait for the network and the
		// window must close now. The viewer's answers may have changed, and the
		// organisation's pending count comes from its own read.
		void Promise.all([
			refreshWhenInvitationChanged(error, queryClient),
			invalidateAllStaffTenantScopes(queryClient),
		]);
	}
	return 'done';
};

const StaffTenantInvitationsPage = () => {
	const { tenantId } = Route.useParams();
	const navigate = Route.useNavigate();
	// The row menu and the invite button follow the viewer's rights (warmed by the loader).
	const rights = useStaffRights();
	const search = parseInvitationRouteSearchParams(
		Route.useSearch() as Record<string, unknown>,
	);
	const queryClient = useQueryClient();
	const { i18n, t } = useTranslation('common');
	const [shouldRedirectToLogout, setShouldRedirectToLogout] = useState(false);
	// The row whose menu opened the window: focus goes back to its button.
	const [revokeTriggerId, setRevokeTriggerId] = useState<string | null>(null);
	const [pendingRevokeRowId, setPendingRevokeRowId] = useState<string | null>(
		null,
	);
	const isInviteDrawerOpen = isInviteDrawerRequested(search.invite, rights);

	const onSearchChange = useTableSearchNavigate(
		(navigateOptions: {
			search: ReturnType<typeof serializeInvitationRouteSearchParams>;
			replace: boolean;
			resetScroll: false;
		}) => void navigate(navigateOptions),
		search,
		(next) =>
			serializeInvitationRouteSearchParams({ ...next, invite: search.invite }),
	);

	const setInviteDrawerOpen = (isOpen: boolean): void => {
		void navigate({
			search: withInviteFlag(search, isOpen),
			replace: true,
			resetScroll: false,
		});
	};

	const controller = useTableController({
		search,
		onSearchChange,
		defaultSort: DEFAULT_SORT,
		defaultSize: DEFAULT_SIZE,
		cursorResetKey: `${tenantId}:${search.status ?? ''}`,
	});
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
	const handleRevoke = async (row: StaffTenantInvitationRow) => {
		const outcome = await runRevoke({
			revoke: revokeInvitation.mutateAsync,
			tenantId,
			invitationId: row.id,
			queryClient,
		});
		if (outcome === 'logout') {
			setShouldRedirectToLogout(true);
		}
		setPendingRevokeRowId(null);
	};

	const promptRevoke = (row: StaffTenantInvitationRow) => {
		setRevokeTriggerId(row.id);
		setPendingRevokeRowId(row.id);
	};

	const columnArgs = {
		locale: i18n.language,
		t,
		isRevokePending: revokeInvitation.isPending,
		onRevoke: promptRevoke,
		mayRevoke: (row: StaffTenantInvitationRow) =>
			rights.can(STAFF_INVITATION_PERMISSION.revokeForTenant, {
				canBeChanged: isStaffTenantInvitationRevocable(row),
			}),
	};
	const onInvite = toInviteAction(rights, () => setInviteDrawerOpen(true));
	const columns = createTenantInvitationColumns(columnArgs);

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
						<InvitationsPageHeader tenant={tenant} onInvite={onInvite} />

						<ConfirmDialog
							isOpen={pendingRevokeRowId !== null}
							title={t('revoke-invitation')}
							description={t('revoke-invitation-confirm-description')}
							confirmLabel={t('revoke')}
							isPending={revokeInvitation.isPending}
							finalFocus={() =>
								document.querySelector<HTMLElement>(
									`[data-testid="staff-tenant-invitation-actions-${revokeTriggerId}"]`,
								)
							}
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
						>
							<p className="text-sm font-medium [overflow-wrap:anywhere]">
								{rows.find((r) => r.id === revokeTriggerId)?.email}
							</p>
						</ConfirmDialog>

						<InvitationsTable
							columns={columns}
							phoneCard={makeInvitationCard(columnArgs)}
							rows={rows}
							query={invitationsQuery}
							controller={controller}
							narrowing={{
								search: controller.search.committed ?? '',
								filterCount: Number(Boolean(search.status)),
								onClear: () =>
									controller.search.clear(() =>
										onSearchChange({
											q: undefined,
											status: undefined,
											cursor: undefined,
										}),
									),
							}}
							filters={filters}
							onInvite={onInvite}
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
