import { staffPermissionsApi } from '~/lib/query/permissions-api';

/** The add-members panel needs `roles.update_for_staff` to assign and
 * `users.list_for_staff` to list the candidates, so the action is hidden unless
 * the caller holds both. Reads the caller's EFFECTIVE grants
 * (`GET /auth/scope-auth-data?scope=staff`, the same entry the jobs pages gate
 * on); a full-access account bypasses per-key checks like the API's
 * PermissionFilter does. Never gate on the permission catalog endpoint. */
const ASSIGN_PERMISSIONS = [
	'staff.roles.update_for_staff',
	'staff.users.list_for_staff',
] as const;

/** Telling who already holds the role is a third, optional read. */
const HOLDERS_PERMISSIONS = ['staff.roles.list_users_for_staff_role'] as const;

const useHoldsAll = (keys: readonly string[]): boolean => {
	const query = staffPermissionsApi.effective.useQuery();

	const data = query.data;
	if (data?.code !== 'staff') {
		return false;
	}
	if (data.isAdmin === true) {
		return true;
	}
	const granted = new Set(data.permissions ?? []);
	return keys.every((key) => granted.has(key));
};

export const useCanAssignStaffRoleMembers = (): boolean =>
	useHoldsAll(ASSIGN_PERMISSIONS);

/** Without it the holders are not asked for (no 403 request): everyone can be
 * chosen and the server's « already assigned » refusal says why. */
export const useCanSeeStaffRoleHolders = (): boolean =>
	useHoldsAll(HOLDERS_PERMISSIONS);
