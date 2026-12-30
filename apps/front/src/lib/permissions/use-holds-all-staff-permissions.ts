import { staffPermissionsApi } from '~/lib/query/permissions-api';

export const useIsFullAccessStaff = (): boolean => {
	const data = staffPermissionsApi.effective.useQuery().data;
	return (
		data?.code === 'staff' &&
		(data.isAdmin === true || (data.permissions ?? []).includes('*'))
	);
};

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
