/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { Route } from './roles';

type Spec = Record<string, { variables: Record<string, unknown> }>;

const preload = vi.hoisted(() => ({
	specs: [] as Spec[],
}));

vi.mock('~/lib/query/route-preload', () => ({
	preloadRouteQueries: (_client: unknown, spec: Spec) => {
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
	context: { queryClient: object; locale: string };
	deps: { role: string | undefined };
};

const runLoader = (role: string | undefined) => {
	const loader = Route.options.loader as
		| ((args: LoaderArgs) => void)
		| undefined;
	if (!loader) {
		throw new Error('expected the route loader');
	}
	loader({ context: { queryClient: {}, locale: 'fr' }, deps: { role } });

	return preload.specs.at(-1) ?? {};
};

beforeEach(() => {
	preload.specs = [];
});

describe('tenant roles route loader', () => {
	test('warms the list first page and the picker without a selected role', () => {
		const spec = runLoader(undefined);

		expect(Object.keys(spec).sort()).toEqual(['picker', 'roles']);
		expect(spec.roles?.variables).toMatchObject({
			tenantId: 'tenant-1',
			size: 50,
		});
	});

	test('also warms the selected role and the catalog when the URL names a role', () => {
		const spec = runLoader('role-9');

		expect(Object.keys(spec).sort()).toEqual([
			'catalog',
			'picker',
			'role',
			'roles',
		]);
		expect(spec.role?.variables).toEqual({
			tenantId: 'tenant-1',
			roleId: 'role-9',
		});
		expect(spec.catalog?.variables).toEqual({
			tenantId: 'tenant-1',
			language: 'fr',
		});
	});
});
