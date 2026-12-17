/**
 * @vitest-environment jsdom
 */

import { vi } from 'vitest';
import { defineTenantPreloadSuite } from '~/__tests__/support/tenant-preload-suite';
import { Route as MembersRoute } from '~/routes/authed/tenant/settings/members';

/**
 * #2340 — the real tenant settings members route preloads both list queries from the route's own query spec (see `tenant-preload-suite.tsx` for the harness rationale).
 */

vi.mock('~/lib/api-client/client-manager', () =>
	import('~/__tests__/support/preload-mocks').then((m) =>
		m.tenantClientManagerModule(),
	),
);

defineTenantPreloadSuite({
	title: 'tenant settings members',
	route: MembersRoute,
	linkTo: '/tenant/settings/members',
	path: '/tenant/settings/members',
	linkLabel: 'open members',
	pageTestId: 'tenant-settings-members-page',
	endpoints: [
		['users', 'get'],
		['invitations', 'get'],
	],
});
