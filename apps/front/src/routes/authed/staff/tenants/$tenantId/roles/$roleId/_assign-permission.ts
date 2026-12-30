import {
	useHoldsAllStaffPermissions,
	useIsFullAccessStaff,
} from '~/lib/permissions/use-holds-all-staff-permissions';

/** Assigning needs the three; the caller's EFFECTIVE grants decide (never the catalog endpoint). */
const ASSIGN_PERMISSIONS = [
	'staff.roles.update_for_tenant',
	'staff.users.update_for_tenant',
	'staff.users.list_for_tenant',
] as const;

const HOLDERS_PERMISSIONS = ['staff.roles.list_users_for_tenant_role'] as const;

/** Giving or taking the full-access role is for full-access staff only. */
export const useCanAssignTenantRoleMembers = (
	isFullAccessRole: boolean,
): boolean => {
	const holdsRights = useHoldsAllStaffPermissions(ASSIGN_PERMISSIONS);
	const isFullAccessStaff = useIsFullAccessStaff();
	return holdsRights && (!isFullAccessRole || isFullAccessStaff);
};

/** Without it the holders are not asked for (no 403 request): the server's « already assigned » refusal says why. */
export const useCanSeeTenantRoleHolders = (): boolean =>
	useHoldsAllStaffPermissions(HOLDERS_PERMISSIONS);
