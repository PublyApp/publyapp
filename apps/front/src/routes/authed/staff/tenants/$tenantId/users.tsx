import { IconAlertCircle } from '@tabler/icons-react';
import { createFileRoute } from '@tanstack/react-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppErrorView } from '~/components/error-views/AppErrorView';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import {
	filterLabelOrAll,
	toggleFilterValue,
} from '~/components/list/list-types';
import QueryDisplay from '~/components/query-display';
import { FloatingSelectionBar } from '~/components/table/floating-selection-bar';
import { useRowSelection } from '~/components/table/use-row-selection';
import {
	buildTableApiVariables,
	useFreezeSearchOnSelection,
	useTableController,
} from '~/components/table/use-table-controller';
import {
	STAFF_TENANT_MEMBER_PERMISSION,
	type StaffRights,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';
import { staffPermissionsApi } from '~/lib/query/permissions-api';
import {
	preloadRouteQueries,
	type RouteQuerySpecEntry,
} from '~/lib/query/route-preload';
import {
	staffTenantUsersApi,
	toStaffTenantUserRows,
	useStaffTenantUsersQuery,
} from '~/lib/query/staff-tenant-users';
import {
	selectStaffTenantCrumbName,
	staffTenantCrumbQuery,
	staffTenantsApi,
	toStaffTenantDetails,
	useStaffTenantDetailsQuery,
} from '~/lib/query/staff-tenants';
import { formatTenantUserStatusLabel } from '~/lib/tenant-user-status';
import { useTableSearchNavigate } from '~/lib/url-state/use-table-search-navigate';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { InviteTenantUserDrawerHost } from './_invite-user-drawer-host';
import { inviteRolesQuery } from './_preload-spec';
import {
	TenantDetailsError,
	TenantDetailsLoading,
	TenantDetailsPageShell,
} from './_tenant-details-shell';
import { TenantUserBulkActions } from './_users-bulk-actions';
import { makeTenantUserColumns } from './_users-columns';
import { TenantUsersFilterMenus } from './_users-filter-menus';
import { TenantUsersPageHeader } from './_users-page-header';
import {
	type KnownTenantUserRole,
	type KnownTenantUserStatus,
	parseTenantUserRoleFilter,
	parseTenantUserStatusFilter,
	parseTenantUsersListSearchParams,
	serializeTenantUserRoleFilter,
	serializeTenantUserStatusFilter,
	serializeTenantUsersListSearchParams,
	type TenantUsersListSearchParamInput,
	type TenantUsersListSearchParams,
} from './_users-search-params';
import { TenantUsersTable } from './_users-table';

// Re-exported for the route's test file (the search-params helpers live in
// `_users-search-params.tsx` so this route stays a single-component file).
export {
	parseTenantUserRoleFilter,
	parseTenantUserStatusFilter,
} from './_users-search-params';

const DEFAULT_SORT = { id: 'created_at', order: 'desc' as const };
const DEFAULT_SIZE = 100;

/** The page's queries, declared once: the loader warms them and the page reads
 * the same variables. The cursor lives in React state, so the loader warms the
 * first page (decision 4). */
const tenantUsersQueries = ({
	tenantId,
	search,
}: {
	tenantId: string;
	search: TenantUsersListSearchParams;
}) => {
	const { q, sortId, sortOrder, size } = buildTableApiVariables(
		search,
		DEFAULT_SORT,
		DEFAULT_SIZE,
	);
	// The row menu and the bulk bar read the viewer's rights: warmed here so no action appears, then goes.
	const permissions = {
		options: staffPermissionsApi.effective,
		variables: undefined,
	};
	const details = {
		options: staffTenantsApi.detail,
		variables: { tenantId },
	};
	const users = {
		options: staffTenantUsersApi.list,
		variables: {
			tenantId,
			q,
			status: search.status,
			access: search.role,
			sortId,
			sortOrder,
			size,
		},
	};
	const roles = inviteRolesQuery(tenantId);

	// The role picker lives in the invite drawer, which only mounts on
	// `?invite=1`: without it the page never reads the roles query.
	const spec: Record<string, RouteQuerySpecEntry> =
		search.invite === 1
			? { details, permissions, roles, users }
			: { details, permissions, users };

	return { details, users, spec };
};

/** The invite buttons only for a viewer who may create users of an organisation. */
const toInviteAction = (
	rights: StaffRights,
	open: () => void,
): (() => void) | undefined =>
	rights.can(STAFF_TENANT_MEMBER_PERMISSION.invite) ? open : undefined;

/** The address alone does not open the drawer for a viewer who may not invite. */
const isInviteDrawerRequested = (invite: unknown, rights: StaffRights) =>
	invite === 1 && rights.can(STAFF_TENANT_MEMBER_PERMISSION.invite);

const StaffTenantUsersPage = () => {
	const { tenantId } = Route.useParams();
	const navigate = Route.useNavigate();
	const search = parseTenantUsersListSearchParams(
		Route.useSearch() as TenantUsersListSearchParamInput,
	);
	const { t } = useTranslation('common');
	// The invite buttons follow the viewer's rights (warmed by the loader).
	const rights = useStaffRights();
	const [shouldLogout, setShouldLogout] = useState(false);
	// #2291 M5: the drawer's Escape/close returns focus to this button.
	const inviteButtonRef = useRef<HTMLButtonElement>(null);

	const selectedStatuses = parseTenantUserStatusFilter(search.status);
	const selectedRoles = parseTenantUserRoleFilter(search.role);
	const isInviteDrawerOpen = isInviteDrawerRequested(search.invite, rights);

	const onSearchChange = useTableSearchNavigate(
		navigate,
		search,
		serializeTenantUsersListSearchParams,
	);

	// Opening PUSHES an entry so Back closes the drawer and keeps the list.
	const setInviteDrawerOpen = (isOpen: boolean): void => {
		if (!isOpen) {
			onSearchChange({ invite: undefined });
			return;
		}
		void navigate({
			search: serializeTenantUsersListSearchParams({ ...search, invite: 1 }),
			resetScroll: false,
		});
	};

	const openUser = (userId: string): void => {
		void navigate({
			to: '/staff/tenants/$tenantId/users/$userId',
			params: { tenantId, userId },
		});
	};

	const controller = useTableController({
		search,
		onSearchChange,
		defaultSort: DEFAULT_SORT,
		defaultSize: DEFAULT_SIZE,
		cursorResetKey: `${tenantId}:${search.status ?? ''}:${search.role ?? ''}`,
	});
	const queries = tenantUsersQueries({ tenantId, search });
	const detailsQuery = useStaffTenantDetailsQuery(queries.details.variables, {
		enabled: tenantId.length > 0,
	});
	const usersQuery = useStaffTenantUsersQuery(
		{
			...queries.users.variables,
			// The cursor lives in React state: the loader warms the first page.
			cursor: controller.apiVariables.cursor,
		},
		{
			enabled: tenantId.length > 0,
		},
	);

	const rows = toStaffTenantUserRows(usersQuery.data?.data);
	const selection = useRowSelection(rows.map((row) => row.id));

	// tenants-r6-F2: freeze the destructive selection target set — cancel a
	// pending search commit the moment selection mode starts (mirrors
	// invitations/index.tsx, staff-users.tsx, roles.tsx); the role/status
	// filter triggers above are disabled for the same reason.
	const { resetDraftToCommitted } = controller.search;
	useFreezeSearchOnSelection(selection.isSelectionMode, resetDraftToCommitted);

	// Plain function: the React Compiler caches the columns per value, so a
	// stable handler identity is not needed — and the empty-deps useCallback
	// here triggered a preserve-memo diagnostic that skipped the component.
	const onUserSessionExpired = () => setShouldLogout(true);
	const columns = makeTenantUserColumns(tenantId, t, onUserSessionExpired);

	if (shouldLogout) {
		return <LogoutRedirect />;
	}

	// Hoisted so the fatal-error gates read plain locals, not query flags —
	// QueryDisplay owns the loading/error/data rendering below.
	const detailsError = detailsQuery.error;
	if (detailsError !== null && shouldLogoutForFailure(detailsError)) {
		return <LogoutRedirect />;
	}

	const usersError = usersQuery.error;
	if (usersError !== null && shouldLogoutForFailure(usersError)) {
		return <LogoutRedirect />;
	}

	const renderTenantMissingSlot = (
		<AppErrorView
			icon={IconAlertCircle}
			code={t('error-500-code')}
			title={t('tenant-details-error-title')}
			description={t('tenant-response-incomplete')}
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

				const setStatuses = (next: KnownTenantUserStatus[]): void =>
					onSearchChange({
						status: serializeTenantUserStatusFilter(next),
						cursor: undefined,
					});
				const setRoles = (next: KnownTenantUserRole[]): void =>
					onSearchChange({
						role: serializeTenantUserRoleFilter(next),
						cursor: undefined,
					});
				const toggleStatus = (status: KnownTenantUserStatus): void =>
					setStatuses(toggleFilterValue(selectedStatuses, status));
				const toggleRole = (role: KnownTenantUserRole): void =>
					setRoles(toggleFilterValue(selectedRoles, role));
				const statusFilterLabel = filterLabelOrAll(
					selectedStatuses,
					t('all-statuses'),
					(status) => formatTenantUserStatusLabel(status, t),
				);
				const roleFilterLabel = filterLabelOrAll(
					selectedRoles,
					t('all-roles'),
					(role) =>
						role === 'full_access' ? t('full-access') : t('standard-access'),
				);

				return (
					<TenantDetailsPageShell
						tenant={tenant}
						activeSection="users"
						testId="staff-tenant-users-page"
						bodyScroll="contained"
					>
						<TenantUsersPageHeader
							usersCount={tenant.usersCount}
							onInvite={toInviteAction(rights, () => setInviteDrawerOpen(true))}
							inviteButtonRef={inviteButtonRef}
						/>

						<TenantUsersTable
							columns={columns}
							tenantId={tenantId}
							onOpenUser={openUser}
							onSessionExpired={onUserSessionExpired}
							rows={rows}
							controller={controller}
							selection={selection}
							narrowing={{
								search: controller.search.committed ?? '',
								filterCount:
									Number(Boolean(search.status)) + Number(Boolean(search.role)),
								onClear: () =>
									controller.search.clear(() =>
										onSearchChange({
											q: undefined,
											status: undefined,
											role: undefined,
											cursor: undefined,
										}),
									),
							}}
							query={usersQuery}
							nextCursor={usersQuery.data?.nextCursor ?? undefined}
							onInvite={toInviteAction(rights, () => setInviteDrawerOpen(true))}
							toolbarEnd={
								<TenantUsersFilterMenus
									selectedRoles={selectedRoles}
									selectedStatuses={selectedStatuses}
									roleFilterLabel={roleFilterLabel}
									statusFilterLabel={statusFilterLabel}
									isSelectionMode={selection.isSelectionMode}
									onSetRoles={setRoles}
									onToggleRole={toggleRole}
									onSetStatuses={setStatuses}
									onToggleStatus={toggleStatus}
								/>
							}
						/>
						<FloatingSelectionBar
							selectedCount={selection.selectedCount}
							visibleCount={rows.length}
							allVisibleSelected={
								rows.length > 0 &&
								rows.every((row) => selection.rowSelection[row.id])
							}
							onClear={selection.clearSelection}
							onSelectAllVisible={() =>
								selection.onSelectionChange(new Set(rows.map((row) => row.id)))
							}
						>
							<TenantUserBulkActions
								tenantId={tenantId}
								tenantCode={tenant.code}
								rows={rows}
								selection={selection}
								onSessionExpired={() => setShouldLogout(true)}
							/>
						</FloatingSelectionBar>

						<InviteTenantUserDrawerHost
							tenantId={tenantId}
							isOpen={isInviteDrawerOpen}
							onOpenChange={setInviteDrawerOpen}
							onSessionExpired={() => setShouldLogout(true)}
							finalFocusRef={inviteButtonRef}
						/>
					</TenantDetailsPageShell>
				);
			}}
		</QueryDisplay>
	);
};

export const Route = createFileRoute(
	'/_authed-layout/staff/tenants/$tenantId/users',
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
			{ kind: 'label', labelKey: 'common:users' },
		],
	},
	validateSearch: (search) =>
		serializeTenantUsersListSearchParams(
			parseTenantUsersListSearchParams(
				search as TenantUsersListSearchParamInput,
			),
		),
	loaderDeps: ({ search }) => search,
	loader: ({ context, deps, params }) => {
		preloadRouteQueries(
			context.queryClient,
			tenantUsersQueries({
				tenantId: params.tenantId,
				search: parseTenantUsersListSearchParams(
					deps as TenantUsersListSearchParamInput,
				),
			}).spec,
		);
	},
	component: StaffTenantUsersPage,
});
