import type { QueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import { normalizeNullableFileUrl } from '~/lib/api-client/resolve-api-file-url';

import type { GetUserAuthDataResult } from '@org/client-ts/models/index';
import { getUserFullName } from '@org/shared-ts/utils/user.utils';

import { session } from './kit';
import { toTrimmedOrNull } from './wire-normalizers';

export type CurrentUser = {
	id: string;
	email: string;
	firstName: string | null;
	lastName: string | null;
	avatarUrl: string | null;
	displayName: string | null;
	/** The caller's EFFECTIVE tenant permission set (C3 A4): `["*"]` when the
	 * resolved account is a tenant Admin, otherwise the role-derived keys.
	 * Empty array while unscoped or for users with no tenant permissions. */
	tenantPermissionKeys: string[];
};

export const toCurrentUser = (
	result: GetUserAuthDataResult | null | undefined,
): CurrentUser | null => {
	const id = toTrimmedOrNull(result?.id);
	if (!id) {
		return null;
	}

	const firstName = toTrimmedOrNull(result?.firstName);
	const lastName = toTrimmedOrNull(result?.lastName);

	// The generated model types this list as (string | null)[]; keep only real
	// key strings so the front never renders or compares a null permission.
	const tenantPermissionKeys = Array.isArray(result?.tenantPermissionKeys)
		? result.tenantPermissionKeys.filter(
				(key): key is string => typeof key === 'string' && key.length > 0,
			)
		: [];

	return {
		id,
		email: toTrimmedOrNull(result?.email) ?? '',
		firstName,
		lastName,
		avatarUrl: normalizeNullableFileUrl(result?.avatarUrl),
		displayName: getUserFullName({ firstName, lastName }) || null,
		tenantPermissionKeys,
	};
};

/** What the gates read: `["*"]` for a tenant Admin, role keys, or `[]`. */
type TenantPermissionKeysResult = { tenantPermissionKeys: string[] };

/**
 * The `current-user` family: `getKey()` (`['current-user']`) is the prefix
 * logout and tab-sync invalidate, and it reaches both leaves.
 *
 * `me` reads through the scope-neutral session client (r3-shell-F3).
 * Session-stable: login/logout invalidate the family, so no refocus refetch.
 * `tenantPermissionKeys` is the same endpoint scoped to the ACTIVE WORKSPACE
 * tenant (`me` sends no `?tenant_id=`, so the C3 backend answers `[]`).
 */
export const currentUserApi = router('current-user', {
	me: session.query<GetUserAuthDataResult>({
		fetch: (client) => client.auth.userAuthData.get(),
		staleTime: Infinity,
		refetchOnWindowFocus: false,
	}),
	tenantPermissionKeys: session.query<TenantPermissionKeysResult, string>({
		fetch: async (client, tenantId) => {
			const result = await client.auth.userAuthData.get({
				queryParameters: { tenantId },
			});
			if (!result) {
				return result;
			}
			// Drop the null holes the generated model allows (as toCurrentUser).
			const keys = Array.isArray(result.tenantPermissionKeys)
				? result.tenantPermissionKeys.filter(
						(k): k is string => typeof k === 'string' && k.length > 0,
					)
				: [];
			return { tenantPermissionKeys: keys };
		},
		staleTime: Infinity,
		refetchOnWindowFocus: false,
		retry: false,
	}),
});

/** Re-resolves the signed-in user everywhere it is read (tab-sync logout). */
export const invalidateCurrentUser = (
	queryClient: Pick<QueryClient, 'invalidateQueries'>,
) => queryClient.invalidateQueries({ queryKey: currentUserApi.getKey() });

type CurrentUserQueryOptions = {
	enabled?: boolean;
	retry?: boolean;
	/**
	 * The auth surface (e.g. `accept-invitation.tsx`) reuses this
	 * scope-agnostic query to detect an already-signed-in visitor, where a
	 * 401 is an expected, normal outcome. Setting this attaches
	 * `meta.skipAuthedErrorBackstop` so the central `handleAuthedQueryError`
	 * backstop (router.tsx, shell-r6-F2) ignores this query's errors
	 * regardless of `window.location.pathname` at the time it settles —
	 * closing the race where a cross-tab login navigates this tab to
	 * `/staff`/`/tenant` while this request is still in flight.
	 */
	authSurface?: boolean;
};

export const useCurrentUserQuery = (options?: CurrentUserQueryOptions) =>
	currentUserApi.me.useQuery({
		enabled: options?.enabled,
		retry: options?.retry,
		meta: options?.authSurface ? { skipAuthedErrorBackstop: true } : undefined,
	});
