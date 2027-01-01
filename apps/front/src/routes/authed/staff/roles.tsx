import { IconEye, IconPlus } from '@tabler/icons-react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { ListPage } from '~/components/list/list-page';
import type { ListFiltersValue } from '~/components/list/list-types';
import {
	DataTableCursorFooter,
	SELECTION_LOCKED_TITLE_KEY,
} from '~/components/table/data-table-chrome';
import { FloatingSelectionBar } from '~/components/table/floating-selection-bar';
import { DataTableRowActions } from '~/components/table/row-actions';
import {
	fromSortingState,
	toSortingState,
} from '~/components/table/sort-descriptor';
import { useRetreatFromEmptyPage } from '~/components/table/use-retreat-from-empty-page';
import { useRowSelection } from '~/components/table/use-row-selection';
import {
	buildTableApiVariables,
	useTableController,
} from '~/components/table/use-table-controller';
import { DropdownMenuItem } from '~/components/ui/dropdown-menu';
import { useHoldsAllStaffPermissions } from '~/lib/permissions/use-holds-all-staff-permissions';
import { staffPermissionsApi } from '~/lib/query/permissions-api';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	staffRolesApi,
	toStaffRoleRows,
	useStaffRolesQuery,
} from '~/lib/query/staff-roles';
import { useTableSearchNavigate } from '~/lib/url-state/use-table-search-navigate';
import { StaffListExportSelectedButton } from '~/routes/authed/staff/staff-list-export-selected';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import {
	buildStaffRoleFilters,
	buildStaffRoleMobileCard,
	buildStaffRoleTotals,
	DEFAULT_STAFF_ROLE_COLUMNS,
	exportStaffRoleRows,
	staffRoleColumns,
} from './_role-columns';
import { buildListSelection, selectedListIds } from './_staff-list-selection';
import {
	buildStaffTeamPanelGroups,
	useStaffTeamOverview,
} from './_staff-list-team';
import { RolesBulkActionsForViewer } from './roles/_roles-bulk-actions';
import {
	parseStaffRoleListSearchParams,
	serializeStaffRoleListSearchParams,
	type StaffRoleListSearchParamInput,
	type StaffRoleListSearchParams,
} from './roles/list-helpers';

const DEFAULT_SORT = { id: 'created_at', order: 'desc' as const };
const DEFAULT_SIZE = 100;

/** The page's list query, declared once: the loader warms it and the page reads
 * the same variables. The loader takes the first page (no cursor, decision 4). */
const staffRolesQueries = ({
	search,
}: {
	search: StaffRoleListSearchParams;
}) => {
	const { q, sortId, sortOrder, size } = buildTableApiVariables(
		search,
		DEFAULT_SORT,
		DEFAULT_SIZE,
	);

	return {
		roles: {
			options: staffRolesApi.list,
			// The roles API paginates on `limit`, not `size`.
			// One chosen type filters on the server (both = no filter), so a
			// page and its counters describe the same collection.
			variables: {
				q,
				sortId,
				sortOrder,
				limit: size,
				type: search.type.length === 1 ? search.type[0] : undefined,
			},
		},
		// The page's actions (new role, bulk delete) read the viewer's rights.
		permissions: {
			options: staffPermissionsApi.effective,
			variables: undefined,
		},
	};
};

/** « New role » only for a viewer who holds the create permission. */
const useNewRoleAction = (label: string) =>
	useHoldsAllStaffPermissions(['staff.roles.create_for_staff'])
		? { label, icon: IconPlus, to: '/staff/roles/new' as const }
		: undefined;

const StaffRolesPage = () => {
	const { t, i18n } = useTranslation('common');
	const newRoleAction = useNewRoleAction(t('new-role'));
	const navigate = Route.useNavigate();
	const [shouldLogout, setShouldLogout] = useState(false);
	const search = parseStaffRoleListSearchParams(
		Route.useSearch() as StaffRoleListSearchParamInput,
	);

	const onSearchChange = useTableSearchNavigate(
		navigate,
		search,
		serializeStaffRoleListSearchParams,
	);

	const controller = useTableController({
		search,
		onSearchChange,
		defaultSort: DEFAULT_SORT,
		defaultSize: DEFAULT_SIZE,
		cursorResetKey: [search.members.join(','), search.type.join(',')].join('|'),
	});
	const queries = staffRolesQueries({ search });
	const listVariables = {
		...queries.roles.variables,
		// The cursor lives in React state, never in URL search (decision 4): the
		// loader warms the first page, the page adds its own cursor.
		cursor: controller.apiVariables.cursor,
	};
	const query = useStaffRolesQuery(listVariables);
	// The overview publishes these variables as the counter only while they
	// carry no filter/search; it owns that guard (see `_staff-list-team.tsx`).
	const team = useStaffTeamOverview({ roles: listVariables });
	const rows = toStaffRoleRows(query.data?.data);
	useRetreatFromEmptyPage(controller.cursor, query, rows.length);
	const selection = useRowSelection(rows.map((row) => row.id));
	const listSelection = buildListSelection(
		rows,
		selection,
		controller.search.resetDraftToCommitted,
	);
	const selectedIds = selectedListIds(rows, selection);

	// `totalCount`/`totalAssignments` cover the whole filtered collection.
	const countsKnown = query.data !== undefined;

	const onSessionExpired = useCallback(() => setShouldLogout(true), []);
	const navigateToTeam = useCallback(
		(
			toBe:
				| '/staff/staff-users'
				| '/staff/invitations'
				| '/staff/roles'
				| '/staff/audit-logs',
		) => {
			void navigate({ to: toBe });
		},
		[navigate],
	);

	const filtersValue: ListFiltersValue = {
		members: search.members,
		type: search.type,
	};

	const setFilters = (next: ListFiltersValue): void => {
		selection.clearSelection();
		onSearchChange({
			members: (next.members ?? []) as StaffRoleListSearchParams['members'],
			type: (next.type ?? []) as StaffRoleListSearchParams['type'],
			cursor: undefined,
		});
	};

	const queryError = query.error;
	if (queryError !== null && shouldLogoutForFailure(queryError)) {
		return <LogoutRedirect />;
	}

	if (shouldLogout) {
		return <LogoutRedirect />;
	}

	return (
		<ListPage
			pageIndex={controller.cursor.pageIndex}
			testId="staff-roles-table"
			ariaLabel={t('roles')}
			title={t('roles')}
			searchPlaceholder={t('search-roles')}
			rows={rows}
			columns={staffRoleColumns(t)}
			defaultColumns={[...DEFAULT_STAFF_ROLE_COLUMNS]}
			lockedColumn="name"
			sorting={toSortingState(controller.sort)}
			onSortingChange={(next) =>
				controller.onSortChange(fromSortingState(next))
			}
			q={search.q ?? ''}
			onSearch={(next) => {
				if (selection.selectedCount > 0) {
					return;
				}
				onSearchChange({ q: next, cursor: undefined });
			}}
			filters={buildStaffRoleFilters(t)}
			filtersValue={filtersValue}
			onFiltersChange={setFilters}
			counts={
				query.data?.counts
					? {
							type: {
								system: query.data.counts.system ?? 0,
								custom: query.data.counts.custom ?? 0,
							},
						}
					: undefined
			}
			countsKnown={countsKnown}
			emptyText={t('list-empty-staff-roles')}
			locale={i18n.language}
			totals={() =>
				buildStaffRoleTotals(
					t,
					query.data?.totalCount,
					query.data?.totalAssignments,
				)
			}
			panelGroups={buildStaffTeamPanelGroups(
				t,
				'roles',
				team.counts,
				navigateToTeam,
			)}
			onOpen={(row) =>
				void navigate({
					to: '/staff/roles/$roleId',
					params: { roleId: row.id },
				})
			}
			openLabel={(row) => t('list-open-row', { name: row.name })}
			rowLabel={(row) => row.name}
			mobileCard={buildStaffRoleMobileCard(t)}
			selection={listSelection}
			renderActions={(row) => (
				<DataTableRowActions
					ariaLabel={t('actions-for', { name: row.name })}
					testId={`staff-role-actions-${row.id}`}
				>
					<DropdownMenuItem
						render={
							<Link to="/staff/roles/$roleId" params={{ roleId: row.id }} />
						}
					>
						<IconEye />
						{t('view-role')}
					</DropdownMenuItem>
				</DataTableRowActions>
			)}
			onExport={() => exportStaffRoleRows(rows, t, i18n.language)}
			newAction={newRoleAction}
			query={query}
			footer={
				rows.length > 0 ? (
					<DataTableCursorFooter
						testId="staff-roles-table"
						pageIndex={controller.cursor.pageIndex}
						size={controller.size}
						onSizeChange={controller.onSizeChange}
						pageRowCount={rows.length}
						hasPreviousPage={controller.cursor.hasPreviousPage}
						hasNextPage={query.data?.nextCursor != null}
						isPaginationPending={query.isFetching}
						onNextPage={() =>
							controller.cursor.onNextPage(query.data?.nextCursor ?? undefined)
						}
						onPreviousPage={controller.cursor.onPreviousPage}
						disabled={selection.isSelectionMode}
						disabledTitle={t(SELECTION_LOCKED_TITLE_KEY)}
						variant="flat"
					/>
				) : null
			}
			bulkBar={
				<FloatingSelectionBar
					selectedCount={selection.selectedCount}
					visibleCount={rows.length}
					allVisibleSelected={
						rows.length > 0 && selectedIds.size === rows.length
					}
					onClear={selection.clearSelection}
					onSelectAllVisible={() =>
						selection.onSelectionChange(new Set(rows.map((row) => row.id)))
					}
				>
					<RolesBulkActionsForViewer
						rows={rows}
						selection={selection}
						onSessionExpired={onSessionExpired}
					/>
					<StaffListExportSelectedButton
						rows={rows}
						selection={selection}
						fileNamePrefix="staff-roles"
						columns={[
							{ header: t('role'), getValue: (row) => row.name },
							{
								header: t('description'),
								getValue: (row) => row.description ?? '',
							},
							{
								header: t('members'),
								getValue: (row) => String(row.userAccountCount ?? ''),
							},
						]}
					/>
				</FloatingSelectionBar>
			}
		/>
	);
};

export const Route = createFileRoute('/_authed-layout/staff/roles')({
	staticData: {
		pageOwnsSecondaryPanel: true,
		crumbs: () => [{ kind: 'label', labelKey: 'nav-staff-roles' }],
	},
	validateSearch: (search) =>
		serializeStaffRoleListSearchParams(
			parseStaffRoleListSearchParams(search as StaffRoleListSearchParamInput),
		),
	loaderDeps: ({ search }) => search,
	loader: ({ context, deps }) => {
		preloadRouteQueries(
			context.queryClient,
			staffRolesQueries({
				// `validateSearch` stores the wire shape (CSV filters); the page
				// re-parses it, so the loader does too.
				search: parseStaffRoleListSearchParams(
					deps as StaffRoleListSearchParamInput,
				),
			}),
		);
	},
	component: StaffRolesPage,
});
