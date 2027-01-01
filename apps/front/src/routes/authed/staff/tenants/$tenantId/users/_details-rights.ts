import {
	STAFF_TENANT_MEMBER_PERMISSION,
	useStaffRights,
} from '~/lib/permissions/use-staff-rights';
import type { StaffTenantUserDetails } from '~/lib/query/staff-tenant-users';

/** What the signed-in staff member may do on this member's page: the route
 * permission and the API's answer for this member, asked together. */
export const useMemberDetailsRights = (user: StaffTenantUserDetails | null) => {
	const rights = useStaffRights();
	const target = { canBeChanged: user?.canBeChanged ?? true };

	return {
		isReady: rights.isReady,
		isFailed: rights.isFailed,
		error: rights.error,
		retry: rights.retry,
		edit:
			rights.can(STAFF_TENANT_MEMBER_PERMISSION.update) &&
			(user?.canBeEdited ?? true),
		changeStatus: rights.can(STAFF_TENANT_MEMBER_PERMISSION.update, target),
		remove: rights.can(STAFF_TENANT_MEMBER_PERMISSION.remove, target),
	};
};
