import { staffPermissionsApi } from '~/lib/query/permissions-api';

/** True when the caller's EFFECTIVE staff grants hold every key (never the catalog endpoint). */
export const useHoldsAllStaffPermissions = (
	keys: readonly string[],
): boolean => {
	const query = staffPermissionsApi.effective.useQuery();

	const data = query.data;
	if (data?.code !== 'staff') {
		return false;
	}
	if (data.isAdmin === true) {
		return true;
	}
	const granted = new Set(data.permissions ?? []);
	return keys.every((key) => granted.has(key));
};
