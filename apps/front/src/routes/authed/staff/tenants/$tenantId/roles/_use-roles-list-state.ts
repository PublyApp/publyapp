import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
	type Narrowing,
	narrowingCause,
} from '~/components/list/list-narrowing';
import { resolveTableBodyState } from '~/components/table/table-body-state';
import { useRowSelection } from '~/components/table/use-row-selection';
import {
	useFreezeSearchOnSelection,
	useTableController,
} from '~/components/table/use-table-controller';
import {
	toStaffTenantRoleRows,
	useDeleteStaffTenantRoleMutation,
	useStaffTenantRolesQuery,
	type StaffTenantRoleRow,
} from '~/lib/query/staff-tenant-roles';
import {
	invalidateAllStaffTenantScopes,
	useStaffTenantDetailsQuery,
} from '~/lib/query/staff-tenants';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

import {
	ROLES_DEFAULT_SIZE,
	ROLES_DEFAULT_SORT,
	tenantRolesListQueries,
} from './_preload-spec';
import { makeTenantRoleColumns } from './_role-columns';
import {
	parseStaffTenantRolesViewMode,
	type StaffTenantRolesSearchParams,
	type StaffTenantRolesViewMode,
	type StaffTenantRoleTypeFilter,
} from './_roles-search-params';
import { useRoleDrawers } from './_use-role-drawers';

type UseStaffTenantRolesListArgs = {
	tenantId: string;
	search: StaffTenantRolesSearchParams;
	t: (key: string, options?: Record<string, unknown>) => string;
	/** Replace-navigate to `next` (every search write on this page but one). */
	applySearch: (next: StaffTenantRolesSearchParams) => void;
	/** Push-navigate to `next` — used when a drawer opens. */
	pushSearch: (next: StaffTenantRolesSearchParams) => void;
	/** Replace the create drawer's entry with a role's detail page. */
	navigateToRole: (roleId: string) => void;
	/** Live dirty flag of the PAGE-owned create form (develop #1306): the page
	 * renders `createMethods.formState.isDirty` and hands it down so this
	 * hook's nav guard reads dirtiness synchronously during render. */
	isCreateFormDirty: boolean;
};

/**
 * Every piece of list state the tenant-roles page renders: URL-state
 * writers, the two drawers (`useRoleDrawers`), the table controller, both
 * queries, selection, and the delete flow. Split out of the route file for `react-doctor/no-giant-component`.
 */
export const useStaffTenantRolesList = ({
	tenantId,
	search,
	t,
	applySearch,
	pushSearch,
	navigateToRole,
	isCreateFormDirty,
}: UseStaffTenantRolesListArgs) => {
	const queryClient = useQueryClient();
	const [deleteTarget, setDeleteTarget] = useState<StaffTenantRoleRow | null>(
		null,
	);
	const [shouldRedirectToLogout, setShouldRedirectToLogout] = useState(false);
	const deleteRole = useDeleteStaffTenantRoleMutation();

	const setTypeFilter = (next: StaffTenantRoleTypeFilter | undefined): void => {
		applySearch({
			...search,
			is_full_access: next === undefined ? undefined : next === 'true',
			cursor: undefined,
		});
	};

	const setView = (next: StaffTenantRolesViewMode): void => {
		applySearch({
			...search,
			view: next === 'table' ? 'table' : undefined,
		});
	};

	const controller = useTableController({
		search,
		onSearchChange: applySearch,
		defaultSort: ROLES_DEFAULT_SORT,
		defaultSize: ROLES_DEFAULT_SIZE,
		cursorResetKey: `${tenantId}:${search.is_full_access ?? ''}`,
	});
	const queries = tenantRolesListQueries({ tenantId, search });
	const detailsQuery = useStaffTenantDetailsQuery(queries.details.variables, {
		enabled: tenantId.length > 0,
	});
	const rolesQuery = useStaffTenantRolesQuery(
		{
			...queries.roles.variables,
			// The cursor lives in React state: the loader warms the first page.
			cursor: controller.apiVariables.cursor,
		},
		{
			enabled: tenantId.length > 0,
		},
	);

	// Stable row identity: the edit drawer keeps the last row it edited.
	const rows = useMemo(
		() => toStaffTenantRoleRows(rolesQuery.data?.data),
		[rolesQuery.data?.data],
	);
	const selection = useRowSelection(rows.map((row) => row.id));

	const drawers = useRoleDrawers({
		search,
		rows,
		applySearch,
		pushSearch,
		navigateToRole,
		isCreateFormDirty,
	});
	const view = parseStaffTenantRolesViewMode(search.view);

	// tenants-r6-F2: freeze the destructive selection target set — cancel a
	// pending search commit the moment selection mode starts (mirrors
	// invitations/index.tsx, staff-users.tsx, staff/roles.tsx); the type
	// filter trigger below is disabled for the same reason.
	const { resetDraftToCommitted } = controller.search;
	useFreezeSearchOnSelection(selection.isSelectionMode, resetDraftToCommitted);

	const columns = makeTenantRoleColumns(
		tenantId,
		t,
		drawers.openEdit,
		setDeleteTarget,
	);

	const narrowing: Narrowing = {
		search: controller.search.committed ?? '',
		filterCount: search.is_full_access === undefined ? 0 : 1,
		onClear: () =>
			controller.search.clear(() =>
				applySearch({
					q: undefined,
					is_full_access: undefined,
					cursor: undefined,
				}),
			),
	};
	const bodyState = resolveTableBodyState({
		isPending: rolesQuery.isPending,
		isError: rolesQuery.isError,
		rowCount: rows.length,
		hasActiveSearch: narrowingCause(narrowing) !== null,
	});

	const toggleCardSelection = (roleId: string): void => {
		const visibleIds = rows.map((row) => row.id);
		const currentlySelected = new Set(
			visibleIds.filter((id) => selection.rowSelection[id]),
		);

		if (currentlySelected.has(roleId)) {
			currentlySelected.delete(roleId);
		} else {
			currentlySelected.add(roleId);
		}

		selection.onSelectionChange(currentlySelected);
	};

	const handleDelete = async () => {
		if (!deleteTarget) {
			return;
		}

		try {
			await deleteRole.mutateAsync({
				tenantId,
				roleId: deleteTarget.id,
			});
		} catch (error) {
			if (shouldLogoutForFailure(error)) {
				setShouldRedirectToLogout(true);
			}
			setDeleteTarget(null);
			return;
		}

		setDeleteTarget(null);
		await invalidateAllStaffTenantScopes(queryClient);
	};

	return {
		bodyState,
		columns,
		controller,
		deleteRole,
		deleteTarget,
		detailsQuery,
		drawers,
		handleDelete,
		narrowing,
		rolesQuery,
		rows,
		selection,
		setDeleteTarget,
		setShouldRedirectToLogout,
		setTypeFilter,
		setView,
		shouldRedirectToLogout,
		toggleCardSelection,
		view,
	};
};
