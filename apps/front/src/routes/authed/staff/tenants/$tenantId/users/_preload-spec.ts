import { staffPermissionsApi } from '~/lib/query/permissions-api';
import { staffTenantUsersApi } from '~/lib/query/staff-tenant-users';
import { staffTenantsApi } from '~/lib/query/staff-tenants';

/**
 * The tenant user detail and edit pages' queries, declared once: the loaders
 * warm them and both pages read the same variables. The user query waits for
 * the tenant on the page (`enabled`), which sequences rendering only.
 */
export const tenantUserQueries = ({
	tenantId,
	userId,
}: {
	tenantId: string;
	userId: string;
}) => ({
	// The actions and the edit form read the viewer's rights: warmed so none flashes.
	permissions: {
		options: staffPermissionsApi.effective,
		variables: undefined,
	},
	details: {
		options: staffTenantsApi.detail,
		variables: { tenantId },
	},
	userDetails: {
		options: staffTenantUsersApi.detail,
		variables: { tenantId, userId },
	},
});
