import { useQuery } from '@tanstack/react-query';
import { staffJobPermissionsQueryOptions } from '~/lib/query/staff-jobs';

import type { GetScopeAuthDataTenant } from '@org/client-ts/models/index';

/** The staff caller's grants, read from the EFFECTIVE permission payload
 * (`GET /auth/scope-auth-data?scope=staff`). A full-access staff account
 * bypasses per-key checks server-side, so it passes every gate here too; the
 * defensive `code === 'staff'` check keeps a stray tenant payload from
 * granting anything. Pure, so every staff gate shares one rule. */
export const toStaffPermissionGate = (
	data: GetScopeAuthDataTenant | undefined,
): ((key: string) => boolean) => {
	const isStaff = data?.code === 'staff';
	const isAdmin = isStaff && data?.isAdmin === true;
	const permissions = isStaff ? (data.permissions ?? []) : [];

	return (key) => isAdmin || permissions.includes(key);
};

/** Permission gate for staff UI affordances: closed while the payload loads. */
export const useHasStaffPermission = (key: string): boolean => {
	const query = useQuery({
		queryKey: staffJobPermissionsQueryOptions.queryKey({}),
		queryFn: () => staffJobPermissionsQueryOptions.fetcher({}),
	});

	return toStaffPermissionGate(query.data)(key);
};
