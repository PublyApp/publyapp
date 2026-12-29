import { staffPermissionsApi } from '~/lib/query/permissions-api';

/** The add-members panel needs all three: `roles.update_for_staff` to assign,
 * `users.list_for_staff` to list the candidates and
 * `roles.list_users_for_staff_role` to tell who already holds the role, so the
 * action is hidden unless the caller holds them. Reads the caller's EFFECTIVE
 * grants (`GET /auth/scope-auth-data?scope=staff`, the same entry the jobs
 * pages gate on); a full-access account bypasses per-key checks like the API's
 * PermissionFilter does. Never gate on the permission catalog endpoint. */
const ASSIGN_PERMISSIONS = [
	'staff.roles.update_for_staff',
	'staff.users.list_for_staff',
	'staff.roles.list_users_for_staff_role',
] as const;

export const useCanAssignStaffRoleMembers = (): boolean => {
	const query = staffPermissionsApi.effective.useQuery();

	const data = query.data;
	if (data?.code !== 'staff') {
		return false;
	}
	if (data.isAdmin === true) {
		return true;
	}
	const granted = data.permissions ?? [];
	return ASSIGN_PERMISSIONS.every((key) => granted.includes(key));
};
