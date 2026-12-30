import { useHoldsAllStaffPermissions } from '~/lib/permissions/use-holds-all-staff-permissions';

/** Linking needs both: to update the person for an organisation and to list the organisations. The caller's EFFECTIVE grants decide. */
const LINK_PERMISSIONS = [
	'staff.users.update_for_tenant',
	'staff.tenants.list',
] as const;

export const useCanLinkTenantUserOrganizations = (): boolean =>
	useHoldsAllStaffPermissions(LINK_PERMISSIONS);
