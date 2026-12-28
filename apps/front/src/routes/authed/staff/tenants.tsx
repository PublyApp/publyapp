import { IconPlus } from '@tabler/icons-react';
import { createFileRoute } from '@tanstack/react-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { ListPage } from '~/components/list/list-page';
import type { ListFiltersValue } from '~/components/list/list-types';
import {
	DataTableCursorFooter,
	SELECTION_LOCKED_TITLE_KEY,
} from '~/components/table/data-table';
import { FloatingSelectionBar } from '~/components/table/floating-selection-bar';
import {
	fromSortingState,
	toSortingState,
} from '~/components/table/sort-descriptor';
import { useRetreatFromEmptyPage } from '~/components/table/use-retreat-from-empty-page';
import { useRowSelection } from '~/components/table/use-row-selection';
import {
	buildTableApiVariables,
	resolveSort,
	useTableController,
} from '~/components/table/use-table-controller';
import { useHasStaffPermission } from '~/lib/permissions/use-has-staff-permission';
import { staffPermissionsApi } from '~/lib/query/permissions-api';
import { preloadRouteQueries } from '~/lib/query/route-preload';
import {
	staffTenantsApi,
	toStaffTenantRows,
	useStaffTenantsQuery,
} from '~/lib/query/staff-tenants';
import { useTableSearchNavigate } from '~/lib/url-state/use-table-search-navigate';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import { TenantBulkActions } from './_tenants-list-bulk-actions';
import { tenantColumns } from './_tenants-list-columns';
import {
	buildArchivedTenantTotals,
	buildTenantFacetCounts,
	buildTenantFilters,
	buildTenantPanelFacetCounts,
	buildTenantMobileCard,
	buildTenantTotals,
	DEFAULT_TENANT_COLUMNS,
	exportTenantRows,
	selectedTenantIds,
	toggleAllTenantSelection,
	toggleTenantSelection,
} from './_tenants-list-config';
import {
	TENANT_RESTORE_PERMISSION,
	TenantLifecycleActionsCell,
} from './_tenants-list-row-actions';
import { TenantStatCards } from './_tenants-list-stat-cards';
import {
	parseTenantListSearchParams,
	serializeTenantListSearchParams,
	serializeTenantStatusFilter,
	type TenantListSearchParamInput,
	type TenantListSearchParams,
	type TenantListWireParams,
} from './tenants-list-helpers';

const DEFAULT_SORT = { id: 'created_at', order: 'desc' as const };
const DEFAULT_SIZE = 100;
const SERVER_SORT_IDS = new Set(['name', 'status', 'created_at', 'updated_at']);

/** Only « archived » is selected: the empty state then speaks of the archive. */
const isArchivedOnly = (statuses: readonly string[]): boolean =>
	statuses.length === 1 && statuses[0] === 'archived';

/** The page's list query, declared once: the loader warms it and the page reads
 * the same variables. The loader takes the first page (no cursor, decision 4). */
const staffTenantsQueries = ({
	search,
}: {
	search: TenantListSearchParams;
}) => {
	// The API only sorts four ids; any other column sorts the loaded page
	// client-side, so the request keeps a valid server order.
	const sort = resolveSort(search, DEFAULT_SORT);
	const serverSort = SERVER_SORT_IDS.has(sort.id);

	return {
		// The restore gate reads it: warmed here so the row menu never appears late.
		permissions: {
			options: staffPermissionsApi.effective,
			variables: undefined,
		},
		tenants: {
			options: staffTenantsApi.list,
			variables: {
				...buildTableApiVariables(search, DEFAULT_SORT, DEFAULT_SIZE),
				// The API filters by status server-side, so a status filter reaches
				// matching organisations on later pages instead of only the loaded one.
				status: serializeTenantStatusFilter(search.status),
				sortId: serverSort ? sort.id : 'created_at',
				sortOrder: serverSort ? sort.order : 'desc',
			},
		},
	};
};

const StaffTenantsPage = () => {
	const { t, i18n } = useTranslation('common');
	const navigate = Route.useNavigate();
	const [shouldLogout, setShouldLogout] = useState(false);
	const search = parseTenantListSearchParams(
		Route.useSearch() as TenantListSearchParamInput,
	);

	const handleListSearchNavigate = (navigateOptions: {
		search: TenantListWireParams;
		replace: boolean;
		resetScroll: false;
	}) => void navigate(navigateOptions);

	const onSearchChange = useTableSearchNavigate(
		handleListSearchNavigate,
		search,
		serializeTenantListSearchParams,
	);

	const controller = useTableController({
		search,
		onSearchChange,
		defaultSort: DEFAULT_SORT,
		defaultSize: DEFAULT_SIZE,
		cursorResetKey: [
			search.q,
			search.status.join(','),
			search.occupancy.join(','),
			search.locale.join(','),
			search.invitations.join(','),
			search.sortId ?? DEFAULT_SORT.id,
			search.sortOrder ?? DEFAULT_SORT.order,
		].join('|'),
	});

	const queries = staffTenantsQueries({ search });
	const query = useStaffTenantsQuery({
		...queries.tenants.variables,
		// The cursor lives in React state, never in URL search (decision 4): the
		// loader warms the first page, the page adds its own cursor.
		cursor: controller.apiVariables.cursor,
	});
	const rows = toStaffTenantRows(query.data?.data);
	useRetreatFromEmptyPage(controller.cursor, query, rows.length);
	const selection = useRowSelection(rows.map((row) => row.id));
	const selectedIds = selectedTenantIds(rows, selection);
	const locale = i18n.language;

	// The list API returns `data` + `nextCursor` only: there is no total count
	// and no per-status count. Counters are exact only when the API proves the
	// loaded page is the whole collection (first page, no next cursor) and no
	// server-side status filter narrows it; otherwise they show « — », never a
	// page-scoped number presented as the total (issue #2275).
	// `totalCount`/`counts` describe the whole filtered collection (#2301).
	const countsKnown = query.data !== undefined;
	const counts = query.data?.counts;
	// The panel counters ignore the other filters but respect the search (#2275).
	const panel = query.data?.panelCounts;

	// Read once for the whole table (and warmed by the loader), not per row.
	const mayRestore = useHasStaffPermission(TENANT_RESTORE_PERMISSION);
	// With « archived » in the status filter the footer describes the archived
	// rows, not the live figures the API counts.
	const archivedTotals = search.status.includes('archived')
		? {
				only: isArchivedOnly(search.status),
				count: panel?.status?.archived ?? 0,
			}
		: null;
	const onSessionExpired = useCallback(() => setShouldLogout(true), []);

	const filtersValue: ListFiltersValue = {
		status: search.status,
		occupancy: search.occupancy,
		locale: search.locale,
		invitations: search.invitations,
	};

	const setFilters = (next: ListFiltersValue): void => {
		selection.clearSelection();
		onSearchChange({
			status: (next.status ?? []) as TenantListSearchParams['status'],
			occupancy: (next.occupancy ?? []) as TenantListSearchParams['occupancy'],
			locale: (next.locale ?? []) as TenantListSearchParams['locale'],
			invitations: (next.invitations ??
				[]) as TenantListSearchParams['invitations'],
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
			testId="staff-tenants-table"
			ariaLabel={t('list-aria')}
			title={t('tenants')}
			searchPlaceholder={t('list-search-placeholder')}
			rows={rows}
			columns={tenantColumns(t, locale)}
			defaultColumns={[...DEFAULT_TENANT_COLUMNS]}
			lockedColumn="name"
			sorting={toSortingState(controller.sort)}
			onSortingChange={(next) =>
				controller.onSortChange(fromSortingState(next))
			}
			q={search.q ?? ''}
			onSearch={(next) => {
				// A pending search must not swap the rows a bulk selection points at.
				if (selection.selectedCount > 0) {
					return;
				}
				onSearchChange({ q: next, cursor: undefined });
			}}
			filters={buildTenantFilters(t)}
			filtersValue={filtersValue}
			onFiltersChange={setFilters}
			// The Filters popover facets within the other filters (status from
			// `panelCounts`, the rest status-filtered `counts`); the side panel keeps whole-collection `panelCounts`.
			counts={buildTenantFacetCounts(counts, panel)}
			panelCounts={buildTenantPanelFacetCounts(panel)}
			countsKnown={countsKnown}
			emptyText={
				isArchivedOnly(search.status)
					? t('list-empty-archived')
					: t('list-empty')
			}
			locale={locale}
			cards={
				query.isPending ? undefined : (
					<TenantStatCards counts={counts ?? null} t={t} />
				)
			}
			totals={
				archivedTotals
					? buildArchivedTenantTotals(t, counts ?? null, archivedTotals)
					: buildTenantTotals(t, counts ?? null)
			}
			// An archived organisation has no detail page (the API answers 404):
			// its row offers no open affordance, only the restore action.
			canOpen={(row) => row.deletedAt === null}
			onOpen={(row) =>
				void navigate({
					to: '/staff/tenants/$tenantId',
					params: { tenantId: row.id },
				})
			}
			openLabel={(row) => t('list-open-row', { name: row.name })}
			mobileCard={buildTenantMobileCard(t, locale)}
			selection={{
				selectedIds,
				onToggle: (id) => toggleTenantSelection(rows, selection, id),
				onToggleAll: (ids) => toggleAllTenantSelection(rows, selection, ids),
			}}
			renderActions={(row) => (
				<TenantLifecycleActionsCell
					tenant={row}
					mayRestore={mayRestore}
					onSessionExpired={onSessionExpired}
				/>
			)}
			onExport={() => exportTenantRows(rows, t, locale)}
			newAction={{
				label: t('new-organization'),
				icon: IconPlus,
				to: '/staff/tenants/new',
			}}
			query={query}
			footer={
				rows.length > 0 ? (
					<DataTableCursorFooter
						testId="staff-tenants-table"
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
					<TenantBulkActions
						rows={rows}
						selection={selection}
						mayRestore={mayRestore}
						onSessionExpired={onSessionExpired}
					/>
				</FloatingSelectionBar>
			}
		/>
	);
};

export const Route = createFileRoute('/_authed-layout/staff/tenants')({
	staticData: {
		crumbs: () => [{ kind: 'label', labelKey: 'nav-tenants' }],
		// The list page owns the whole side panel (its filter-shortcut groups,
		// #2274 §4.1): the shell must not stack its static section nav above
		// them, as the prototype's Organisations list does not (PROMPT §4.2).
		pageOwnsSecondaryPanel: true,
	},
	validateSearch: (search) =>
		serializeTenantListSearchParams(
			parseTenantListSearchParams(search as TenantListSearchParamInput),
		),
	loaderDeps: ({ search }) => search,
	loader: ({ context, deps }) => {
		preloadRouteQueries(
			context.queryClient,
			staffTenantsQueries({
				// `validateSearch` stores the wire shape (CSV filters); the page
				// re-parses it, so the loader does too.
				search: parseTenantListSearchParams(deps as TenantListSearchParamInput),
			}),
		);
	},
	component: StaffTenantsPage,
});
