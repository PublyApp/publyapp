import type { GetScopeAuthDataTenant } from '@org/client-ts/models/index';

const viewer = (
	payload: Pick<GetScopeAuthDataTenant, 'isAdmin' | 'permissions'>,
): GetScopeAuthDataTenant =>
	// The wire model only needs these three fields for the rights questions.
	({ code: 'staff', ...payload }) as GetScopeAuthDataTenant;

/** The three viewers every rights test uses. */
export const FULL_ACCESS_VIEWER = viewer({ isAdmin: true, permissions: ['*'] });

/** A staff member who can change staff users, without full access. */
export const LIMITED_VIEWER = viewer({
	isAdmin: false,
	permissions: [
		'staff.users.list_for_staff',
		'staff.users.suspend_for_staff',
		'staff.users.reactivate_for_staff',
		'staff.users.delete_for_staff',
		'staff.users.update_for_staff',
		'staff.users.update_roles_for_staff',
		'staff.users.update_email_for_staff',
	],
});

/** A staff member who can only read. */
export const READ_ONLY_VIEWER = viewer({
	isAdmin: false,
	permissions: ['staff.users.list_for_staff', 'staff.users.get_for_staff'],
});

/** A staff member who may suspend, and nothing more. */
const SUSPEND_ONLY_VIEWER = viewer({
	isAdmin: false,
	permissions: ['staff.users.suspend_for_staff'],
});

/** May change the identity of a staff user, not their roles. */
const UPDATE_ONLY_VIEWER = viewer({
	isAdmin: false,
	permissions: ['staff.users.update_for_staff'],
});

/** May change the roles of a staff user, not their identity. */
const ROLES_ONLY_VIEWER = viewer({
	isAdmin: false,
	permissions: ['staff.users.update_roles_for_staff'],
});

/** May suspend an organisation, and nothing more. */
const TENANT_SUSPEND_ONLY_VIEWER = viewer({
	isAdmin: false,
	permissions: ['staff.tenants.suspend'],
});

/** May change the roles of an organisation, not create or delete them. */
const TENANT_ROLE_UPDATE_ONLY_VIEWER = viewer({
	isAdmin: false,
	permissions: ['staff.roles.update_for_tenant'],
});

/** A staff member who can change an e-mail address and nothing else. */
const EMAIL_ONLY_VIEWER = viewer({
	isAdmin: false,
	permissions: ['staff.users.update_email_for_staff'],
});

/** May create organisations, not upload an image. */
const TENANT_CREATE_ONLY_VIEWER = viewer({
	isAdmin: false,
	permissions: ['staff.tenants.create'],
});

export const VIEWERS = {
	tenantCreateOnly: TENANT_CREATE_ONLY_VIEWER,
	tenantSuspendOnly: TENANT_SUSPEND_ONLY_VIEWER,
	tenantRoleUpdateOnly: TENANT_ROLE_UPDATE_ONLY_VIEWER,
	emailOnly: EMAIL_ONLY_VIEWER,
	updateOnly: UPDATE_ONLY_VIEWER,
	rolesOnly: ROLES_ONLY_VIEWER,
	suspendOnly: SUSPEND_ONLY_VIEWER,
	full: FULL_ACCESS_VIEWER,
	limited: LIMITED_VIEWER,
	readOnly: READ_ONLY_VIEWER,
} as const;
