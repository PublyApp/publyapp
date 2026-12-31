import { IconPlus } from '@tabler/icons-react';
import { createFileRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { LogoutRedirect } from '~/components/error-views/LogoutRedirect';
import { ListPage } from '~/components/list/list-page';
import {
	DataTableCursorFooter,
	SELECTION_LOCKED_TITLE_KEY,
} from '~/components/table/data-table';
import { FloatingSelectionBar } from '~/components/table/floating-selection-bar';
import {
	fromSortingState,
	toSortingState,
} from '~/components/table/sort-descriptor';
import { preloadRouteQueries } from '~/lib/query/route-preload';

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
import { useTenantListRights } from './_tenants-list-rights';
import { TenantLifecycleActionsCell } from './_tenants-list-row-actions';
import { TenantStatCards } from './_tenants-list-stat-cards';
import { staffTenantsQueries, useTenantListState } from './_tenants-list-state';
import {
	parseTenantListSearchParams,
	serializeTenantListSearchParams,
	type TenantListSearchParamInput,
} from './tenants-list-helpers';

const StaffTenantsPage = () => {
	const { t, i18n } = useTranslation('common');
	const navigate = Route.useNavigate();
	const {
		search,
		onSearchChange,
		controller,
		query,
		rows,
		selection,
		counts,
		panel,
		archivedTotals,
		onSessionExpired,
		filtersValue,
		setFilters,
		shouldLogout,
	} = useTenantListState({
		rawSearch: Route.useSearch() as TenantListSearchParamInput,
		navigate: (options) => void navigate(options),
	});
	const selectedIds = selectedTenantIds(rows, selection);
	const locale = i18n.language;
	const countsKnown = query.data !== undefined;
	const { rights, mayCreate, maySelect } = useTenantListRights();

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
			emptyText={t('list-empty')}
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
			// Nothing to do to a selection without a change right: no checkboxes.
			selection={
				maySelect
					? {
							selectedIds,
							onToggle: (id) => toggleTenantSelection(rows, selection, id),
							onToggleAll: (ids) =>
								toggleAllTenantSelection(rows, selection, ids),
						}
					: undefined
			}
			renderActions={(row) => (
				<TenantLifecycleActionsCell
					tenant={row}
					rights={rights}
					onSessionExpired={onSessionExpired}
				/>
			)}
			onExport={() => exportTenantRows(rows, t, locale)}
			newAction={
				mayCreate
					? {
							label: t('new-organization'),
							icon: IconPlus,
							to: '/staff/tenants/new',
						}
					: undefined
			}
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
						rights={rights}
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
