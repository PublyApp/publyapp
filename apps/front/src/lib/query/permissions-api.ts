import { router } from 'react-query-kit';
import type { PermissionsPayload } from '~/lib/permissions/effective-permissions';

import { session, tenantScope } from './kit';

/**
 * EFFECTIVE permissions of the signed-in user for one tenant
 * (`/auth/scope-auth-data?scope=<tenant>`), read by `usePermissions` and
 * warmed by the post loaders. `variables` is the ACTIVE WORKSPACE tenant id;
 * callers pass `skipToken` until the picker resolved it. Session-stable:
 * roles change through admin actions; login/logout clear the whole cache.
 */
export const tenantPermissionsApi = router('tenant', {
	effectivePermissions: tenantScope.query<PermissionsPayload, string>({
		fetch: async (client, tenantId) =>
			(await client.auth.scopeAuthData.get({
				queryParameters: { scope: tenantId },
			})) ?? {},
		staleTime: Infinity,
		refetchOnWindowFocus: false,
	}),
});

/** Wire shape of GET /auth/user-auth-data (only what the gates read). */
type TenantPermissionKeysResult = {
	/** EFFECTIVE set for ?tenant_id= (C3 A4): `["*"]` for a tenant Admin,
	 * role-derived keys otherwise, `[]` when the scope is unusable. */
	tenantPermissionKeys: string[];
};

/**
 * The session query scoped to the ACTIVE WORKSPACE tenant. Nested under the
 * `current-user` family, so `invalidateCurrentUser` reaches it.
 *
 * Why not reuse the current-user query: that surface is deliberately
 * scope-agnostic (`r3-shell-F3`) and sends no `?tenant_id=`, so the C3
 * backend answers `[]`. Reads through the scope-neutral session client: the
 * staff and tenant-header clients do not apply to `/auth/user-auth-data`.
 */
export const currentUserApi = router('current-user', {
	tenantPermissionKeys: session.query<TenantPermissionKeysResult, string>({
		fetch: async (client, tenantId) => {
			const result = await client.auth.userAuthData.get({
				queryParameters: { tenantId },
			});
			if (!result) {
				return result;
			}
			// The generated model widens this list to (string|null)[]|null;
			// normalise so the gate never sees null holes (same defence as
			// toCurrentUser's mapper in lib/query/auth.ts).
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
