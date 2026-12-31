import { staffPermissionsApi } from '~/lib/query/permissions-api';

import type { GetScopeAuthDataTenant } from '@org/client-ts/models/index';

import { toStaffPermissionGate } from './use-has-staff-permission';

/** Staff permission keys of the staff-user actions (the route permissions of the API). */
export const STAFF_USER_PERMISSION = {
	suspend: 'staff.users.suspend_for_staff',
	reactivate: 'staff.users.reactivate_for_staff',
	delete: 'staff.users.delete_for_staff',
	update: 'staff.users.update_for_staff',
	updateRoles: 'staff.users.update_roles_for_staff',
	updateEmail: 'staff.users.update_email_for_staff',
} as const;

/** What the screen knows of the row an action targets. */
type RightsTarget = { isFullAccess: boolean };

export type StaffRights = {
	/** « May the signed-in staff member do `key`, to this row?» Comfort only:
	 * the API stays the judge. Closed while the rights load. Mirrors the API
	 * rule that a full-access account is acted on by full access only; the
	 * rest of the rule (a colleague's permissions) is not on the row, so the
	 * API still answers there. */
	can: (key: string, target?: RightsTarget) => boolean;
};

/** Pure: the viewer's effective staff payload -> the question above. */
export const toStaffRights = (
	data: GetScopeAuthDataTenant | undefined,
): StaffRights => {
	const holds = toStaffPermissionGate(data);
	const isFullAccess = data?.code === 'staff' && holds('*');
	return {
		can: (key, target) =>
			isFullAccess || (holds(key) && target?.isFullAccess !== true),
	};
};

/** The one place the staff screens ask « may I do this to this row? ». Read the
 * loader-warmed query, so no action appears and then goes away. */
export const useStaffRights = (): StaffRights =>
	toStaffRights(staffPermissionsApi.effective.useQuery().data);
