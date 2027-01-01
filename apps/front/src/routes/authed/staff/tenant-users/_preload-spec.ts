import { staffPermissionsApi } from '~/lib/query/permissions-api';
import { staffGlobalTenantUsersApi } from '~/lib/query/staff-global-tenant-users';

/** The details shell's query, shared by both tabs: the loader warms it and the
 * shell reads the same variables. */
export const globalTenantUserQueries = ({ userId }: { userId: string }) => ({
	// Both tabs read the viewer's rights: warmed so no action appears, then goes.
	permissions: {
		options: staffPermissionsApi.effective,
		variables: undefined,
	},
	details: {
		options: staffGlobalTenantUsersApi.detail,
		variables: { userId },
	},
});
