import {
	type StaffRights,
	STAFF_TENANT_MEMBER_PERMISSION,
} from '~/lib/permissions/use-staff-rights';

/** The invite buttons only for a viewer who may create users of an organisation. */
export const toInviteAction = (
	rights: StaffRights,
	open: () => void,
): (() => void) | undefined =>
	rights.can(STAFF_TENANT_MEMBER_PERMISSION.invite) ? open : undefined;

/** The address alone does not open the drawer for a viewer who may not invite. */
export const isInviteDrawerRequested = (invite: unknown, rights: StaffRights) =>
	invite === 1 && rights.can(STAFF_TENANT_MEMBER_PERMISSION.invite);
