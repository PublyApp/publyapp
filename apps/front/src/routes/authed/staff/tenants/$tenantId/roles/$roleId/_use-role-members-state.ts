import { useMemo, useState } from 'react';
import { useOffsetPageClamp } from '~/components/table/offset-pagination';
import { useTableController } from '~/components/table/use-table-controller';
import {
	toStaffTenantRoleMemberRows,
	useStaffTenantRoleDetailsQuery,
	useStaffTenantRoleMembersQuery,
} from '~/lib/query/staff-tenant-roles';
import { useStaffTenantDetailsQuery } from '~/lib/query/staff-tenants';
import type { TableSearchParams } from '~/lib/url-state/table-search-params';

import { makeRoleMemberColumns } from '../_role-member-columns';
import {
	ROLE_MEMBERS_DEFAULT_SIZE,
	ROLE_MEMBERS_DEFAULT_SORT,
	roleUsersQueries,
} from './_preload-spec';
import type { RoleMembersSearchParams } from './_role-members-search';

type UseStaffTenantRoleMembersArgs = {
	tenantId: string;
	roleId: string;
	/** Validated route search (`Route.useSearch()`), owned by the URL. */
	search: RoleMembersSearchParams;
	/** Opens (`true`) or closes (`false`) the assign drawer via the URL
	 * `assign=1` flag. Owned by the route file so the TanStack `navigate`
	 * generics stay there; only event handlers may call it. */
	setAssignDrawerOpen: (isOpen: boolean) => void;
	/** Commits the next table search params to the URL. Same ownership rule:
	 * called exclusively from toolbar event handlers downstream. */
	onMembersSearchChange: (next: TableSearchParams) => void;
	t: (key: string, options?: Record<string, unknown>) => string;
	language: string;
};

/**
 * Every piece of members-tab state the role members page renders: the
 * table controller, the chained tenant/role/members queries, the derived
 * rows and columns, and the offset-page clamp. Split out of the route file
 * for `react-doctor/no-giant-component`; semantics are unchanged.
 */
export const useStaffTenantRoleMembers = ({
	tenantId,
	roleId,
	search,
	setAssignDrawerOpen,
	onMembersSearchChange,
	t,
	language,
}: UseStaffTenantRoleMembersArgs) => {
	const [shouldRedirectToLogout, setShouldRedirectToLogout] = useState(false);
	const isAssignDrawerOpen = search.assign === 1;

	const [membersPageIndex, setMembersPageIndex] = useState(0);
	const membersController = useTableController({
		search,
		onSearchChange: onMembersSearchChange,
		defaultSort: ROLE_MEMBERS_DEFAULT_SORT,
		defaultSize: ROLE_MEMBERS_DEFAULT_SIZE,
	});

	const queries = roleUsersQueries({ tenantId, roleId, search });
	const tenantQuery = useStaffTenantDetailsQuery(
		queries.tenantDetails.variables,
		{ enabled: tenantId.length > 0 },
	);
	// Hoisted locals keep raw query flags out of the chained-query gates.
	const tenantQueryIsPending = tenantQuery.isPending;
	const tenantQueryIsError = tenantQuery.isError;
	const detailQuery = useStaffTenantRoleDetailsQuery(
		queries.roleDetails.variables,
		{
			enabled:
				tenantId.length > 0 &&
				roleId.length > 0 &&
				!tenantQueryIsPending &&
				!tenantQueryIsError,
		},
	);
	const detailQueryIsPending = detailQuery.isPending;
	const detailQueryIsError = detailQuery.isError;
	const membersQuery = useStaffTenantRoleMembersQuery(
		{
			...queries.roleMembers.variables,
			// The page index lives in React state: the loader warms page 0.
			pageIndex: membersPageIndex,
		},
		{
			enabled:
				tenantId.length > 0 &&
				roleId.length > 0 &&
				!tenantQueryIsPending &&
				!tenantQueryIsError &&
				!detailQueryIsPending &&
				!detailQueryIsError,
		},
	);
	// A deliberate reset (tenant/role identity, search, sort, or size
	// change) must always win over a clamp derived from the destination
	// query's count - including an already-warm cached count, not just a
	// missing one (#999 review follow-up). `useOffsetPageClamp` is now a
	// pure derivation: it returns the value the pageIndex should hold, and
	// the caller commits it during render via React's documented
	// adjust-state-while-rendering pattern. That replaces the previous
	// `useEffect(setPageIndex(clamped))` pattern, which violated
	// no-pass-data-to-parent / no-pass-live-state-to-parent and
	// re-rendered the parent one frame late (#691).
	const clampedMembersPageIndex = useOffsetPageClamp({
		pageIndex: membersPageIndex,
		size: membersController.size,
		count: membersQuery.data?.count,
		resetKeys: [
			tenantId,
			roleId,
			membersController.search.committed,
			membersController.sort.id,
			membersController.sort.order,
			membersController.size,
		],
	});
	if (clampedMembersPageIndex !== membersPageIndex) {
		setMembersPageIndex(clampedMembersPageIndex);
	}
	const memberRows = useMemo(
		() => toStaffTenantRoleMemberRows(membersQuery.data?.users),
		[membersQuery.data?.users],
	);
	const memberColumns = useMemo(
		() => makeRoleMemberColumns(tenantId, t, language),
		[language, tenantId, t],
	);

	return {
		detailQuery,
		isAssignDrawerOpen,
		memberColumns,
		memberRows,
		membersController,
		membersPageIndex,
		membersQuery,
		setAssignDrawerOpen,
		setMembersPageIndex,
		setShouldRedirectToLogout,
		shouldRedirectToLogout,
		tenantQuery,
	};
};
