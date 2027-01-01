import { buildTableApiVariables } from '~/components/table/use-table-controller';
import { staffPermissionsApi } from '~/lib/query/permissions-api';
import {
	staffTenantPermissionCatalogApi,
	staffTenantRolesApi,
} from '~/lib/query/staff-tenant-roles';
import { staffTenantsApi } from '~/lib/query/staff-tenants';
import type { TableSearchParams } from '~/lib/url-state/table-search-params';

// Members shown in the Overview avatar stack / preview before "View all".
// It uses the same canonical offset-paginated endpoint as the full Members tab.
const MEMBERS_PREVIEW_LIMIT = 5;

type RoleDetailsQueryArgs = {
	tenantId: string;
	roleId: string;
	locale: string;
};

/**
 * The role-detail layout's queries, declared once: the loader warms them and
 * `useStaffTenantRoleDetails` reads the same variables. The page's `enabled`
 * gates (wait for the tenant query, drawer open, …) stay on the page — they
 * sequence rendering, they do not change the variables.
 */
export const roleDetailsQueries = ({
	tenantId,
	roleId,
	locale,
}: RoleDetailsQueryArgs) => ({
	tenantDetails: {
		options: staffTenantsApi.detail,
		variables: { tenantId },
	},
	roleDetails: {
		options: staffTenantRolesApi.details,
		variables: { tenantId, roleId },
	},
	permissionCatalog: {
		options: staffTenantPermissionCatalogApi.catalog,
		variables: { language: locale },
	},
	roleMembers: {
		options: staffTenantRolesApi.members,
		variables: {
			tenantId,
			roleId,
			pageIndex: 0,
			size: MEMBERS_PREVIEW_LIMIT,
			sortId: 'created_at',
			sortOrder: 'desc' as const,
		},
	},
	rolePermissionKeys: {
		options: staffTenantRolesApi.permissionKeys,
		variables: { tenantId, roleId },
	},
	permissions: { options: staffPermissionsApi.effective, variables: undefined },
});

/** The full Members tab and the Members page share one list default. */
export const ROLE_MEMBERS_DEFAULT_SORT = {
	id: 'created_at',
	order: 'desc' as const,
};
export const ROLE_MEMBERS_DEFAULT_SIZE = 20;

const roleMembersListQuery = ({
	tenantId,
	roleId,
	search,
}: {
	tenantId: string;
	roleId: string;
	search: TableSearchParams;
}) => {
	const { q, sortId, sortOrder, size } = buildTableApiVariables(
		search,
		ROLE_MEMBERS_DEFAULT_SORT,
		ROLE_MEMBERS_DEFAULT_SIZE,
	);

	return {
		options: staffTenantRolesApi.members,
		// The page index lives in React state: the loader warms page 0.
		variables: { tenantId, roleId, q, sortId, sortOrder, pageIndex: 0, size },
	};
};

/**
 * The Members section's query (`roles/$roleId/members`): the tab keeps its
 * search in React state, so a fresh mount reads the default list. The
 * layout's `roleDetailsQueries` loader warms the rest. The assign drawer is
 * closed until the user opens it, so its candidate list is not warmed.
 */
export const roleMembersQueries = ({
	tenantId,
	roleId,
	search = {},
}: {
	tenantId: string;
	roleId: string;
	search?: TableSearchParams;
}) => ({
	roleMembers: roleMembersListQuery({ tenantId, roleId, search }),
	permissions: { options: staffPermissionsApi.effective, variables: undefined },
});

/** What the role sections read besides the layout's queries: the viewer's rights,
 * which decide the actions they offer. Warmed so none appears and then goes. */
export const roleSectionQueries = () => ({
	permissions: { options: staffPermissionsApi.effective, variables: undefined },
});
