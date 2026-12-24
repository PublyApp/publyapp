import { router } from 'react-query-kit';
import type { PermissionsPayload } from '~/lib/permissions/effective-permissions';

import type { GetScopeAuthDataTenant } from '@org/client-ts/models/index';

import { staff, tenantScope } from './kit';

/**
 * EFFECTIVE permissions of the signed-in user for one tenant
 * (`/auth/scope-auth-data?scope=<tenant>`), read by `usePermissions` and
 * warmed by the post loaders. `variables` is the ACTIVE WORKSPACE tenant id;
 * callers pass `skipToken` until the picker resolved it. Session-stable:
 * roles change through admin actions; login/logout clear the whole cache.
 * Keyed `['tenant','permissions']`, so `getKey()` is this family only.
 */
export const tenantPermissionsApi = router(['tenant', 'permissions'], {
	effective: tenantScope.query<PermissionsPayload, string>({
		resource: 'tenant permissions',
		// No `?? {}`: an empty body must fail through the scope's `required()`
		// wrapper (kit.ts), never resolve as "signed in, no permission at all".
		fetch: (client, tenantId) =>
			client.auth.scopeAuthData.get({
				queryParameters: { scope: tenantId },
			}),
		staleTime: Infinity,
		refetchOnWindowFocus: false,
	}),
});

/**
 * The signed-in STAFF user's EFFECTIVE grants
 * (`GET /auth/scope-auth-data?scope=staff`), read by the staff jobs and role
 * pages and warmed by their loaders. Its own family, not a jobs query: a
 * dead-letter requeue (`invalidateStaffJobsQueries`) must not refetch it. The
 * permission-CATALOG endpoint (`/staff/permissions/scopes/staff`) lists every
 * definable key and must never gate UI. Kiota models the union as
 * `GetScopeAuthDataTenant`.
 */
export const staffPermissionsApi = router(['staff', 'permissions'], {
	effective: staff.query<GetScopeAuthDataTenant>({
		fetch: (client) =>
			client.auth.scopeAuthData.get({ queryParameters: { scope: 'staff' } }),
	}),
});
