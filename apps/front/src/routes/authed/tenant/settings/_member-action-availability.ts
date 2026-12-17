import {
	getMembershipActionLabel,
	getNormalizedTenantUserStatus,
} from '~/components/members/member-status-rule';
import {
	TENANT_PERMISSION,
	type EffectivePermissions,
} from '~/lib/permissions/effective-permissions';

export type Availability = {
	suspend: boolean;
	reactivate: boolean;
	remove: boolean;
};

export type MemberActionKind = keyof Availability;

export type MemberTarget = {
	id: string;
	displayName: string;
	isFullAccess: boolean;
	status: string | null;
};

/** Who is acting; `isFullAccess` comes from the permission grant (`*`), never
 * from the loaded page. */
export type MemberActor = {
	userId: string | null;
	isFullAccess: boolean;
	can: EffectivePermissions['can'];
};

const NOTHING = {
	suspend: false,
	reactivate: false,
	remove: false,
} as const;

export const isSelf = (member: MemberTarget, actor: MemberActor) =>
	actor.userId !== null && member.id === actor.userId;

const availabilityFor = (
	member: MemberTarget,
	actor: MemberActor,
): Availability => {
	const status = getMembershipActionLabel(
		getNormalizedTenantUserStatus(member.status),
	);
	const canSuspend = actor.can(TENANT_PERMISSION.membersSuspend);

	return {
		suspend: canSuspend && status === 'suspend',
		reactivate: canSuspend && status === 'reactivate',
		remove: actor.can(TENANT_PERMISSION.membersRemove),
	};
};

/** Which actions a row offers. Mirrors the API refusals the page already has
 * the data for (own account, owner row for a non-owner), so no click is offered
 * that can only fail; the other refusals (last admin, race) come back as a
 * toast. */
export const getMemberActionAvailability = (
	member: MemberTarget,
	actor: MemberActor,
): Availability => {
	// An owner row is closed to an actor who is not an owner.
	if (isSelf(member, actor) || (member.isFullAccess && !actor.isFullAccess)) {
		return NOTHING;
	}

	return availabilityFor(member, actor);
};

/** Both gates of the API route, and `roles.view` for the picker (without it
 * the drawer could only remove roles, so no entry). Open on the own row (an
 * Owner may change their own roles), closed on an Owner row for a non-Owner. */
const canManageRoles = (can: EffectivePermissions['can']) =>
	can(
		TENANT_PERMISSION.membersManage,
		TENANT_PERMISSION.rolesAssignMembers,
		TENANT_PERMISSION.rolesView,
	);

export const canChangeMemberRoles = (
	member: MemberTarget,
	actor: MemberActor,
) => canManageRoles(actor.can) && (!member.isFullAccess || actor.isFullAccess);

/** True when the actor may act on at least one kind of row. */
export const canActOnMembers = (can: EffectivePermissions['can']) =>
	can(TENANT_PERMISSION.membersSuspend) ||
	can(TENANT_PERMISSION.membersRemove) ||
	canManageRoles(can);

/** True when the actor holds at least one of the two invitation permissions. */
export const canActOnInvitations = (can: EffectivePermissions['can']) =>
	can(TENANT_PERMISSION.invitationsResend) ||
	can(TENANT_PERMISSION.invitationsRevoke);
