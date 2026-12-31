import { useCallback, useState } from 'react';
import type { ListFiltersValue } from '~/components/list/list-types';
import { useRetreatFromEmptyPage } from '~/components/table/use-retreat-from-empty-page';
import { useRowSelection } from '~/components/table/use-row-selection';
import {
	buildTableApiVariables,
	resolveSort,
	useTableController,
} from '~/components/table/use-table-controller';
import { staffPermissionsApi } from '~/lib/query/permissions-api';
import {
	staffTenantsApi,
	toStaffTenantRows,
	useStaffTenantsQuery,
} from '~/lib/query/staff-tenants';
import { useTableSearchNavigate } from '~/lib/url-state/use-table-search-navigate';

import {
	parseTenantListSearchParams,
	serializeTenantListSearchParams,
	serializeTenantStatusFilter,
	type TenantListSearchParamInput,
	type TenantListSearchParams,
	type TenantListWireParams,
} from './tenants-list-helpers';

export const DEFAULT_SORT = { id: 'created_at', order: 'desc' as const };
const DEFAULT_SIZE = 100;
const SERVER_SORT_IDS = new Set(['name', 'status', 'created_at', 'updated_at']);

/** Only « archived » is selected: the empty state then speaks of the archive. */
const isArchivedOnly = (statuses: readonly string[]): boolean =>
	statuses.length === 1 && statuses[0] === 'archived';

/** The page's list query, declared once: the loader warms it and the page reads
 * the same variables. The loader takes the first page (no cursor, decision 4). */
export const staffTenantsQueries = ({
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

/** The list's search, paging, rows, selection and counters: everything the page reads before it draws. */
export const useTenantListState = ({
	rawSearch,
	navigate,
}: {
	rawSearch: TenantListSearchParamInput;
	navigate: (options: {
		search: TenantListWireParams;
		replace: boolean;
		resetScroll: false;
	}) => void;
}) => {
	const [shouldLogout, setShouldLogout] = useState(false);
	const search = parseTenantListSearchParams(rawSearch);

	const onSearchChange = useTableSearchNavigate(
		navigate,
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

	// The list API returns `data` + `nextCursor` only: there is no total count
	// and no per-status count. Counters are exact only when the API proves the
	// loaded page is the whole collection (first page, no next cursor) and no
	// server-side status filter narrows it; otherwise they show « — », never a
	// page-scoped number presented as the total (issue #2275).
	// `totalCount`/`counts` describe the whole filtered collection (#2301).
	const counts = query.data?.counts;
	// The panel counters ignore the other filters but respect the search (#2275).
	const panel = query.data?.panelCounts;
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

	return {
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
	};
};
