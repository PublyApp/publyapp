/**
 * @vitest-environment jsdom
 */

import { vi } from 'vitest';
import type {
	FakeClientCall,
	FakeResponse,
} from '~/__tests__/support/preload-harness';
import { defineTenantPreloadSuite } from '~/__tests__/support/tenant-preload-suite';
import { Route as SecurityRoute } from '~/routes/authed/tenant/account/security';

/**
 * #2340: the real tenant account security route preloads the own-sessions list from the
 * route's own query spec. See `tenant-preload-suite.tsx` for the harness rationale.
 */

vi.mock('~/lib/api-client/client-manager', () =>
	import('~/__tests__/support/preload-mocks').then((m) =>
		m.tenantClientManagerModule(),
	),
);

/** The sessions endpoint answers with a list: no session is enough to mount the page. */
const noSessions = (call: FakeClientCall): FakeResponse =>
	call.path.at(-2) === 'sessions' ? Object.assign([]) : {};

defineTenantPreloadSuite({
	title: 'tenant account security',
	route: SecurityRoute,
	linkTo: '/tenant/account/security',
	path: '/tenant/account/security',
	linkLabel: 'open security',
	pageTestId: 'tenant-account-security-page',
	endpoints: [['account', 'sessions', 'get']],
	respond: noSessions,
});
