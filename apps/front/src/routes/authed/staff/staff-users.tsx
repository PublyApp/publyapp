import { IconEye, IconPlus } from '@tabler/icons-react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import type { FilterCounts } from '~/components/list/filter-menu';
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
import {
	STAFF_INVITATION_PERMISSION,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';
import { staffPermissionsApi } from '~/lib/query/permissions-api';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	staffUsersApi,
	toStaffUserRows,
	useStaffUsersQuery,
} from '~/lib/query/staff-users';
import { useTableSearchNavigate } from '~/lib/url-state/use-table-search-navigate';
import { StaffListExportSelectedButton } from '~/routes/authed/staff/staff-list-export-selected';
import { getBrowserTimeZone } from '~/utils/format-time';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { buildListSelection, selectedListIds } from './_staff-list-selection';
import {
	buildStaffRolesPanelGroup,
	buildStaffTeamPanelGroups,
	useStaffTeamOverview,
} from './_staff-list-team';
import {
	buildStaffUserFilters,
	buildStaffUserMobileCard,
	buildStaffUserTotals,
	DEFAULT_STAFF_USER_COLUMNS,
	exportStaffUserRows,
	staffUserColumns,
	staffUserExportColumns,
} from './_staff-users-list-config';
import { StaffUsersStatCards } from './_staff-users-list-stat-cards';
import { StaffUsersListBulkActions } from './staff-users/_list-bulk-actions';
import {
	parseStaffUserListSearchParams,
	serializeStaffUserListSearchParams,
	type StaffUserListSearchParamInput,
	type StaffUserListSearchParams,
} from './staff-users/list-helpers';

const DEFAULT_SORT = { id: 'created_at', order: 'desc' as const };
const DEFAULT_SIZE = 100;

/** The page's list query, declared once: the loader warms it and the page reads
 * the same variables. The loader takes the first page (no cursor, decision 4). */
const staffUsersQueries = ({
	search,
}: {
	search: StaffUserListSearchParams;
}) => ({
	// The actions read it: warmed here so none appears, then goes.
	permissions: {
		options: staffPermissionsApi.effective,
		variables: undefined,
	},
	users: {
		options: staffUsersApi.list,
		variables: {
			...buildTableApiVariables(search, DEFAULT_SORT, DEFAULT_SIZE),
			status: search.status.length > 0 ? search.status.join(',') : undefined,
			// Access level, filtered by the API so it spans every page.
			access: search.role.length > 0 ? search.role.join(',') : undefined,
			// « Connectés aujourd'hui » is the viewer's local day.
			timeZone: getBrowserTimeZone(),
		},
	},
});

const StaffUsersPage = () => {
	const { t, i18n } = useTranslation('common');
	const { t: tStaff } = useTranslation('staff-users');
	const navigate = Route.useNavigate();
	const [shouldLogout, setShouldLogout] = useState(false);
	const search = parseStaffUserListSearchParams(
		Route.useSearch() as StaffUserListSearchParamInput,
	);

	const onSearchChange = useTableSearchNavigate(
		navigate,
		search,
		serializeStaffUserListSearchParams,
	);

	const controller = useTableController({
		search,
		onSearchChange,
		defaultSort: DEFAULT_SORT,
		defaultSize: DEFAULT_SIZE,
		cursorResetKey: [
			search.status.join(','),
			search.role.join(','),
			search.sortId ?? DEFAULT_SORT.id,
			search.sortOrder ?? DEFAULT_SORT.order,
		].join('|'),
	});

	const rights = useStaffRights();
	const queries = staffUsersQueries({ search });
	const listVariables = {
		...queries.users.variables,
		// The cursor lives in React state, never in URL search (decision 4): the
		// loader warms the first page, the page adds its own cursor.
		cursor: controller.apiVariables.cursor,
	};
	const query = useStaffUsersQuery(listVariables);
	// The overview publishes these variables as the counter only while they
	// carry no filter/search; it owns that guard (see `_staff-list-team.tsx`).
	const team = useStaffTeamOverview({ staff: listVariables });
	const rows = toStaffUserRows(query.data?.data);
	useRetreatFromEmptyPage(controller.cursor, query, rows.length);
	const selection = useRowSelection(rows.map((row) => row.id));
	const listSelection = buildListSelection(
		rows,
		selection,
		controller.search.resetDraftToCommitted,
	);
	const selectedIds = selectedListIds(rows, selection);

	// The list response carries `totalCount`/`counts` for the whole filtered
	// collection, so the totals row and filter badges never sum the page.
	const countsKnown = query.data !== undefined;
	const counts = query.data?.counts;
	const listCounts: FilterCounts = {
		status: {
			active: team.staffCounts?.active ?? null,
			suspended: team.staffCounts?.suspended ?? null,
		},
	};
	if (counts !== undefined && counts !== null) {
		// Whole-collection access-level facet (ignores its own filter).
		listCounts.role = {
			full_access: counts.fullAccess ?? 0,
			standard: counts.standardAccess ?? 0,
		};
	}

	const onSessionExpired = useCallback(() => setShouldLogout(true), []);
	const navigateToRole = useCallback(
		(roleId: string) => {
			void navigate({
				to: '/staff/roles/$roleId/users',
				params: { roleId },
			});
		},
		[navigate],
	);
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
		status: search.status,
		role: search.role,
	};

	const setFilters = (next: ListFiltersValue): void => {
		selection.clearSelection();
		onSearchChange({
			status: (next.status ?? []) as StaffUserListSearchParams['status'],
			role: (next.role ?? []) as StaffUserListSearchParams['role'],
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
			testId="staff-users-table"
			ariaLabel={tStaff('staff-users-page-title')}
			title={tStaff('staff-users-page-title')}
			searchPlaceholder={t('search-staff-users')}
			rows={rows}
			columns={staffUserColumns(t, i18n.language)}
			defaultColumns={[...DEFAULT_STAFF_USER_COLUMNS]}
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
			filters={buildStaffUserFilters(t)}
			filtersValue={filtersValue}
			onFiltersChange={setFilters}
			counts={listCounts}
			countsKnown={countsKnown}
			emptyText={t('list-empty-staff-users')}
			locale={i18n.language}
			cards={<StaffUsersStatCards counts={team.staffCounts} t={t} />}
			totals={() => buildStaffUserTotals(t, counts, search.role)}
			panelGroups={[
				...buildStaffTeamPanelGroups(t, 'staff', team.counts, navigateToTeam),
				...buildStaffRolesPanelGroup(t, team.roles, navigateToRole),
			]}
			panelOrder={['team', 'status', 'staff-roles']}
			onOpen={(row) =>
				void navigate({
					to: '/staff/staff-users/$userId',
					params: { userId: row.id },
				})
			}
			openLabel={(row) => t('list-open-row', { name: row.displayName })}
			rowLabel={(row) => row.displayName}
			mobileCard={buildStaffUserMobileCard(t)}
			selection={listSelection}
			renderActions={(row) => (
				<DataTableRowActions
					ariaLabel={t('actions-for', { name: row.displayName })}
					testId={`staff-user-actions-${row.id}`}
				>
					<DropdownMenuItem
						render={
							<Link
								to="/staff/staff-users/$userId"
								params={{ userId: row.id }}
							/>
						}
					>
						<IconEye />
						{t('view-profile')}
					</DropdownMenuItem>
				</DataTableRowActions>
			)}
			onExport={() => exportStaffUserRows(rows, t, i18n.language)}
			newAction={
				rights.can(STAFF_INVITATION_PERMISSION.create)
					? {
							label: t('invite-member'),
							icon: IconPlus,
							to: '/staff/invitations/new',
						}
					: undefined
			}
			query={query}
			footer={
				rows.length > 0 ? (
					<DataTableCursorFooter
						testId="staff-users-table"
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
					<StaffUsersListBulkActions
						rows={rows}
						selection={selection}
						onSessionExpired={onSessionExpired}
						rights={rights}
					/>
					<StaffListExportSelectedButton
						rows={rows}
						selection={selection}
						fileNamePrefix="staff-users"
						columns={staffUserExportColumns(t)}
					/>
				</FloatingSelectionBar>
			}
		/>
	);
};

export const Route = createFileRoute('/_authed-layout/staff/staff-users')({
	staticData: {
		i18nNamespaces: ['staff-users'],
		pageOwnsSecondaryPanel: true,
		crumbs: () => [{ kind: 'label', labelKey: 'nav-staff-breadcrumb' }],
	},
	validateSearch: (search) =>
		serializeStaffUserListSearchParams(
			parseStaffUserListSearchParams(search as StaffUserListSearchParamInput),
		),
	loaderDeps: ({ search }) => search,
	loader: ({ context, deps }) => {
		preloadRouteQueries(
			context.queryClient,
			staffUsersQueries({
				// `validateSearch` stores the wire shape (CSV filters); the page
				// re-parses it, so the loader does too.
				search: parseStaffUserListSearchParams(
					deps as StaffUserListSearchParamInput,
				),
			}),
		);
	},
	component: StaffUsersPage,
});
