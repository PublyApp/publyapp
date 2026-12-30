import { useHoldsAllStaffPermissions } from '~/lib/permissions/use-holds-all-staff-permissions';

/** Linking needs both: update the person for an organisation, and list the organisations. */
export const useCanLinkTenantUserOrganizations = (): boolean =>
	useHoldsAllStaffPermissions([
		'staff.users.update_for_tenant',
		'staff.tenants.list',
	]);
