/**
 * @vitest-environment jsdom
 */

import { vi } from 'vitest';
import type { FakeClientCall } from '~/__tests__/support/preload-harness';
import { defineTenantPreloadSuite } from '~/__tests__/support/tenant-preload-suite';
import { Route as RolesRoute } from '~/routes/authed/tenant/settings/roles';

/**
 * #2340: the real tenant settings roles route preloads the list from the
 * route's own query spec. The same loader also warms the selected role's
 * matrix when the URL names a role. See `tenant-preload-suite.tsx` for the
 * harness rationale.
 */

vi.mock('~/lib/api-client/client-manager', () =>
	import('~/__tests__/support/preload-mocks').then((m) =>
		m.tenantClientManagerModule(),
	),
);

/** The page gate reads the effective permissions: grant everything so the page mounts. */
const grantAll = (call: FakeClientCall) =>
	call.path.at(-2) === 'scopeAuthData' ? { permissions: ['*'] } : {};

defineTenantPreloadSuite({
	title: 'tenant settings roles',
	route: RolesRoute,
	linkTo: '/tenant/settings/roles',
	path: '/tenant/settings/roles',
	linkLabel: 'open roles',
	pageTestId: 'tenant-settings-roles-page',
	endpoints: [['roles', 'get']],
	respond: grantAll,
});
