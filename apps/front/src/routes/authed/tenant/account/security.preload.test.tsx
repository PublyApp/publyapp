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

/** The sessions endpoint answers with a list (none is enough to mount the page); the
 * signed-in user needs an id so the page keeps it instead of asking again. */
const answers = (call: FakeClientCall): FakeResponse => {
	if (call.path.at(-2) === 'sessions') {
		return Object.assign([]);
	}
	if (call.path.at(-2) === 'userAuthData') {
		return { id: 'user-1', email: 'me@example.test' };
	}
	return {};
};

defineTenantPreloadSuite({
	title: 'tenant account security',
	route: SecurityRoute,
	linkTo: '/tenant/account/security',
	path: '/tenant/account/security',
	linkLabel: 'open security',
	pageTestId: 'tenant-account-security-page',
	endpoints: [
		['account', 'sessions', 'get'],
		['auth', 'userAuthData', 'get'],
	],
	// The signed-in user is not tenant-scoped.
	scoped: [['account', 'sessions', 'get']],
	respond: answers,
});
