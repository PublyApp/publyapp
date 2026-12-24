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

const USERS = ['users', 'get'] as const;
const INVITATIONS = ['invitations', 'get'] as const;
const PERMISSIONS = ['auth', 'scopeAuthData', 'get'] as const;

defineTenantPreloadSuite({
	title: 'tenant settings members',
	route: MembersRoute,
	linkTo: '/tenant/settings/members',
	path: '/tenant/settings/members',
	linkLabel: 'open members',
	pageTestId: 'tenant-settings-members-page',
	endpoints: [USERS, INVITATIONS, PERMISSIONS],
	// The permissions request is session-scoped, not tenant-prefixed.
	scoped: [USERS, INVITATIONS],
	// An owner: the invitations tab, and its count, need the right to view them.
	respond: (call) =>
		call.path.includes('scopeAuthData') ? { permissions: ['*'] } : {},
	variants: [{ title: 'the invitations tab', search: { tab: 'invitations' } }],
});
