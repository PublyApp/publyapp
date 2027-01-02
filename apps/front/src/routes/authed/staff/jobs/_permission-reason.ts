import type { StaffJobPermissions } from './_permissions';

/** Why an action is not available yet: rights loading, rights that failed to load (unknown, not refused), or refused. */
export const pickPermissionReason = (
	permissions: Pick<StaffJobPermissions, 'isPending' | 'loadError'>,
	texts: { checking: string; unverified: string; denied: string },
): string => {
	if (permissions.isPending) {
		return texts.checking;
	}
	if (permissions.loadError) {
		return texts.unverified;
	}
	return texts.denied;
};
