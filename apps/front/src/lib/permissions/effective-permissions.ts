/** Tenant permission keys the front tests, spelled as `GET /auth/scope-auth-data`
 * emits them (`Permission.CreateTenantPermission` prefixes every tenant key with
 * `tenant.`). */
export const TENANT_PERMISSION = {
	postsView: 'tenant.posts.view',
	postsCreate: 'tenant.posts.create',
	postsEdit: 'tenant.posts.edit',
	postsDelete: 'tenant.posts.delete',
	postsPublish: 'tenant.posts.publish',
	settingsEdit: 'tenant.settings.edit',
	socialAccountsPublish: 'tenant.socialaccounts.publish',
	socialAccountsManage: 'tenant.socialaccounts.manage',
	accessSettings: 'tenant.modules.access_settings',
	rolesView: 'tenant.roles.view',
	rolesAssignMembers: 'tenant.roles.assign_members',
	membersManage: 'tenant.members.manage',
	membersSuspend: 'tenant.members.suspend',
	membersRemove: 'tenant.members.remove',
	invitationsView: 'tenant.invitations.view',
	invitationsCreate: 'tenant.invitations.create',
	invitationsRevoke: 'tenant.invitations.revoke',
	invitationsResend: 'tenant.invitations.resend',
} as const;

export type PermissionKey =
	(typeof TENANT_PERMISSION)[keyof typeof TENANT_PERMISSION];

/** Value object: the effective permission set of one scope. */
export type EffectivePermissions = {
	/** The `*` grant: the actor is a full-access member (an owner). */
	hasFullAccess: boolean;
	/** True only when EVERY key is granted (same rule as the server filter). */
	can: (...keys: readonly [PermissionKey, ...PermissionKey[]]) => boolean;
};

/** Wire shape read from `/auth/scope-auth-data` (only what the gates need). */
export type PermissionsPayload = {
	permissions?: readonly (string | null)[] | null;
};

/** Full-access sentinel. Mirrors the server rule `PermissionLogic.IsFullAccess`
 * (apps/api/Lib/Filters/PermissionFilter.cs): a set containing it passes every
 * key. `isAdmin` is deliberately ignored. */
const FULL_ACCESS = '*';

const normalize = (payload: PermissionsPayload | null | undefined) => {
	const granted = new Set<string>();
	for (const entry of payload?.permissions ?? []) {
		const trimmed = typeof entry === 'string' ? entry.trim() : '';
		if (trimmed.length > 0) {
			granted.add(trimmed);
		}
	}
	return granted;
};

/** Adapter: wire payload -> value object. Closed by default (nothing granted). */
export const toEffectivePermissions = (
	payload: PermissionsPayload | null | undefined,
): EffectivePermissions => {
	const granted = normalize(payload);
	const hasFullAccess = granted.has(FULL_ACCESS);

	return {
		hasFullAccess,
		can: (...keys) => keys.every((key) => hasFullAccess || granted.has(key)),
	};
};

/** Closed set returned while the payload is unknown (loading, error, disabled). */
export const NO_PERMISSIONS: EffectivePermissions =
	toEffectivePermissions(null);
