/**
 * @vitest-environment jsdom
 */

import { vi } from 'vitest';
import { definePreloadSuite } from '~/__tests__/support/preload-suite';
import { Route as DestinationRoute } from '~/routes/authed/staff/roles-new';

/**
 * #2340 — the real staff new role route preloads its page queries from the
 * route's own query spec (see `staff-users.preload.test.tsx` for the harness
 * rationale).
 *
 * Hover warms each page query exactly once and renders nothing. After the
 * click the page's own hooks observe the very queries the loader warmed — a
 * warmed key the page does not read would stay without observers — and the
 * fresh data is reused: no additional fetch.
 */

vi.mock('~/lib/api-client/client-manager', () =>
	import('~/__tests__/support/preload-mocks').then((m) =>
		m.clientManagerModule(),
	),
);

definePreloadSuite({
	title: 'staff new role',
	route: DestinationRoute,
	linkTo: '/staff/roles/new',
	path: '/staff/roles/new',
	linkLabel: 'open new role',
	// A viewer with full access: the page offers its actions.
	responses: [
		[
			['auth', 'scopeAuthData', 'get'],
			{ code: 'staff', isAdmin: true, permissions: ['*'] },
		],
	],
	endpoints: [
		[['staff', 'permissions', 'scopes', 'staff', 'get'], 1],
		[['auth', 'scopeAuthData', 'get'], 1],
	],
	warmed: 2,
});
