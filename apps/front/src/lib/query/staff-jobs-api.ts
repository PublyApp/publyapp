import { router } from 'react-query-kit';

import type { GetScopeAuthDataTenant } from '@org/client-ts/models/index';
import { scopedKey } from '@org/shared-ts/lib/query/create-hooks';

import { staff } from './kit';

/**
 * The staff-jobs key family as a react-query-kit router (#2766): one router
 * per API module, one leaf per query/mutation. Every leaf key is
 * `[...family, leafName, variables?]`, so `staffJobsApi.getKey()` is the
 * family-wide invalidation prefix and `staffJobsApi.permissions.getKey()`
 * its own entry. Pages call `<leaf>.useQuery()`, loaders name
 * `options: staffJobsApi.<leaf>` in their preload spec — nothing spells a
 * key by hand.
 *
 * Slice 1 holds the permissions leaf only; the queue / dead-letter /
 * system-jobs leaves still live in `staff-jobs.ts` until their slice, under
 * the same `['staff', 'staff-jobs']` prefix.
 */
export const staffJobsApi = router(scopedKey('staff', ['staff-jobs']), {
	/**
	 * The signed-in staff user's EFFECTIVE grants
	 * (`GET /auth/scope-auth-data?scope=staff`). The permission-CATALOG
	 * endpoint (`/staff/permissions/scopes/staff`) lists every definable key
	 * and must never gate UI. Kiota models the union as `GetScopeAuthDataTenant`.
	 */
	permissions: staff.query<GetScopeAuthDataTenant>({
		fetch: (client) =>
			client.auth.scopeAuthData.get({ queryParameters: { scope: 'staff' } }),
	}),
});
