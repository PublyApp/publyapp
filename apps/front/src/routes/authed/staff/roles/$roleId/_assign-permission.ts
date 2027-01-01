import { useHoldsAllStaffPermissions } from '~/lib/permissions/use-holds-all-staff-permissions';

/** Assigning needs both; the caller's EFFECTIVE grants decide (never the catalog endpoint). */
const ASSIGN_PERMISSIONS = [
	'staff.roles.update_for_staff',
	'staff.users.list_for_staff',
] as const;

const HOLDERS_PERMISSIONS = ['staff.roles.list_users_for_staff_role'] as const;

export const useCanAssignStaffRoleMembers = (): boolean =>
	useHoldsAllStaffPermissions(ASSIGN_PERMISSIONS);

/** Without it the holders are not asked for (no 403 request): everyone can be
 * chosen and the server's « already assigned » refusal says why. */
export const useCanSeeStaffRoleHolders = (): boolean =>
	useHoldsAllStaffPermissions(HOLDERS_PERMISSIONS);

/** Removing holders needs the route permission, and a role the viewer may give
 * (every holder holds what the role holds, and the target guard looks at that). */
export const useCanUnassignStaffRoleMembers = (mayGive: boolean): boolean =>
	useHoldsAllStaffPermissions(['staff.roles.update_for_staff']) && mayGive;
