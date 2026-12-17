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

/** Who is acting. `isFullAccess` stays `undefined` while the actor's own row
 * is not on the loaded page: the API then has the last word. */
export type MemberActor = {
	userId: string | null;
	isFullAccess: boolean | undefined;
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
	const status = member.status?.trim().toLowerCase();
	const canSuspend = actor.can(TENANT_PERMISSION.membersSuspend);

	return {
		suspend: canSuspend && status === 'active',
		reactivate: canSuspend && status === 'suspended',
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
	// An owner row is closed once the actor is known not to be an owner.
	if (
		isSelf(member, actor) ||
		(member.isFullAccess && actor.isFullAccess === false)
	) {
		return NOTHING;
	}

	return availabilityFor(member, actor);
};

/** True when the actor may act on at least one kind of row. */
export const canActOnMembers = (can: EffectivePermissions['can']) =>
	can(TENANT_PERMISSION.membersSuspend) || can(TENANT_PERMISSION.membersRemove);
