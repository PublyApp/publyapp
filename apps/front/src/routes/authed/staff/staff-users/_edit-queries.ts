import { staffPermissionsApi } from '~/lib/query/permissions-api';
import { staffRolesApi } from '~/lib/query/staff-roles';
import { staffUsersApi } from '~/lib/query/staff-users';

import { ROLE_PAGE_SIZE } from './_edit-schema';

/**
 * The edit page's three queries, declared once: the loader warms them and
 * `useEditFormData` reads the same variables. The role search the user types
 * and the role cursor live in React state, so the loader warms the first,
 * unfiltered page of the role list (decision 4).
 */
export const staffUserEditQueries = ({ userId }: { userId: string }) => ({
	// The actions read it: warmed here so none appears, then goes.
	permissions: {
		options: staffPermissionsApi.effective,
		variables: undefined,
	},
	details: {
		options: staffUsersApi.details,
		variables: { userId },
	},
	userRoles: {
		options: staffUsersApi.roles,
		variables: { userId },
	},
	roles: {
		options: staffRolesApi.list,
		variables: {
			limit: ROLE_PAGE_SIZE,
			sortId: 'name',
			sortOrder: 'asc' as const,
		},
	},
});
