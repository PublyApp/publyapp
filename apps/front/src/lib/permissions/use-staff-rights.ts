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

/** Staff permission keys of the staff-invitation actions (the route permissions of the API). */
export const STAFF_INVITATION_PERMISSION = {
	resend: 'staff.invitations.resend_for_staff',
	revoke: 'staff.invitations.revoke_for_staff',
	link: 'staff.invitations.get_link_for_staff',
	create: 'staff.invitations.create_for_staff',
	revokeForTenant: 'staff.invitations.revoke_for_tenant',
} as const;

/** Staff permission keys of the actions on a member of an organisation (the route permissions of the API). */
export const STAFF_TENANT_MEMBER_PERMISSION = {
	/** Edit, suspend, reactivate and unlink-by-suspension share the update key. */
	update: 'staff.users.update_for_tenant',
	remove: 'staff.users.delete_for_tenant',
	invite: 'staff.users.create_for_tenant',
} as const;

/** Staff permission keys of the actions on an organisation (the route permissions of the API). */
export const STAFF_TENANT_PERMISSION = {
	create: 'staff.tenants.create',
	update: 'staff.tenants.update',
	suspend: 'staff.tenants.suspend',
	reactivate: 'staff.tenants.reactivate',
	delete: 'staff.tenants.delete',
	restore: 'staff.tenants.restore',
} as const;

/** Staff permission keys of the actions on the roles of an organisation (the route permissions of the API). */
export const STAFF_TENANT_ROLE_PERMISSION = {
	create: 'staff.roles.create_for_tenant',
	update: 'staff.roles.update_for_tenant',
	delete: 'staff.roles.delete_for_tenant',
} as const;

/** Staff permission key of exporting the audit logs (the route permission of the API). */
export const STAFF_AUDIT_LOG_PERMISSION = {
	export: 'staff.audit_logs.export',
} as const;

/** Staff permission key of uploading an image, e.g. a logo (the route permission of the API). */
export const STAFF_UPLOAD_PERMISSION = {
	create: 'staff.uploads.create',
} as const;

/** What the screen knows of the row an action targets. */
type RightsTarget = { canBeChanged: boolean };

export type StaffRights = {
	/** « May the signed-in staff member do `key`, to this row?» Holds the key,
	 * and the API said the row can be changed. Comfort only: the API stays the
	 * judge, no rule is copied here. Closed while the rights load. */
	can: (key: string, target?: RightsTarget) => boolean;
};

/** Pure: the viewer's effective staff payload -> the question above. */
export const toStaffRights = (
	data: GetScopeAuthDataTenant | undefined,
): StaffRights => {
	const holds = toStaffPermissionGate(data);
	return {
		can: (key, target) =>
			holds(key) && (target === undefined || target.canBeChanged),
	};
};

/** What a screen knows of the viewer's rights while it waits for them. */
export type StaffRightsState = {
	/** The rights are known. */
	isReady: boolean;
	/** The request failed and nothing is known: offer a retry, never a refusal. */
	isFailed: boolean;
	error: unknown;
	retry: () => void;
};

/** The one place the staff screens ask « may I do this to this row? ». Three
 * states: loading (`!isReady && !isFailed`), failed with no data (`isFailed`),
 * known (`isReady`). Until they are known `can` answers no: a screen shows a
 * spinner or a retry, never a refusal. */
export const useStaffRights = (): StaffRights & StaffRightsState => {
	const query = staffPermissionsApi.effective.useQuery();
	return {
		...toStaffRights(query.data),
		isReady: query.data !== undefined,
		isFailed: query.isError && query.data === undefined,
		error: query.error,
		retry: () => void query.refetch(),
	};
};
