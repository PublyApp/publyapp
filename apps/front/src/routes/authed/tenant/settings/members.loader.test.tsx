/**
 * @vitest-environment jsdom
 */
import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { tenantPermissionsApi } from '~/lib/query/permissions-api';

import { Route } from './members';

const preload = vi.hoisted(() => ({
	specs: [] as Record<string, unknown>[],
}));

vi.mock('~/lib/query/route-preload', () => ({
	preloadRouteQueries: (_client: unknown, spec: Record<string, unknown>) => {
		preload.specs.push(spec);
	},
}));

vi.mock('~/lib/query/tenants-for-picker', async () => {
	const actual = await vi.importActual<
		typeof import('~/lib/query/tenants-for-picker')
	>('~/lib/query/tenants-for-picker');
	return { ...actual, resolveWorkspaceTenantIdFromCache: () => 'tenant-1' };
});

type LoaderArgs = {
	context: { queryClient: QueryClient };
	deps: { invite?: 1; roles?: string };
};

const warmedWith = (permissions?: string[]) => {
	const queryClient = new QueryClient();
	if (permissions !== undefined) {
		queryClient.setQueryData(
			tenantPermissionsApi.effective.getKey('tenant-1'),
			{ permissions },
		);
	}
	const loader = Route.options.loader as
		| ((args: LoaderArgs) => void)
		| undefined;
	if (!loader) {
		throw new Error('expected the route loader');
	}
	loader({ context: { queryClient }, deps: {} });

	return Object.keys(preload.specs.at(-1) ?? {}).sort();
};

beforeEach(() => {
	preload.specs = [];
});

describe('tenant members route loader', () => {
	test('leaves the invitations out when the cached permissions refuse them', () => {
		expect(warmedWith(['tenant.members.view'])).toEqual([
			'members',
			'permissions',
			'picker',
		]);
	});

	test.each([
		['not known yet', undefined],
		['granted', ['tenant.invitations.view']],
		['full access', ['*']],
	])('warms the invitations when the right is %s', (_label, permissions) => {
		expect(warmedWith(permissions)).toContain('invitations');
	});
});
