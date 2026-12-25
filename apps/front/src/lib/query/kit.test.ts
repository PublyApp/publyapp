// @vitest-environment node
import { QueryClient } from '@tanstack/react-query';
import { router } from 'react-query-kit';
import { describe, expect, test, vi } from 'vitest';
import type { StubApiClient } from '~/test-helpers/stub-api-client';

const mocks = vi.hoisted(() => ({
	tenantScopeClient: { marker: 'tenant-scope' } satisfies StubApiClient,
	sessionClient: { marker: 'session' } satisfies StubApiClient,
	tenantClient: (tenantId: string) =>
		({ marker: `tenant:${tenantId}` }) satisfies StubApiClient,
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateClient: (tenantId: string) => mocks.tenantClient(tenantId),
		getOrCreateSessionClient: () => mocks.sessionClient,
		getOrCreateTenantScopeClient: () => mocks.tenantScopeClient,
	}),
}));

import { session, tenant, tenantScope } from './kit';

describe('kit scopes', () => {
	test('a leaf reads through its scope client and builds its own key', async () => {
		const seen: unknown[] = [];
		const api = router(['tenant', 'demo'], {
			marker: tenantScope.query<string, { id: string }>({
				fetch: (client, { id }) => {
					seen.push(client);
					return Promise.resolve(id);
				},
			}),
		});

		await expect(api.marker.fetcher({ id: '1' })).resolves.toBe('1');
		expect(seen).toEqual([mocks.tenantScopeClient]);
		expect(api.marker.getKey({ id: '1' })).toEqual([
			'tenant',
			'demo',
			'marker',
			{ id: '1' },
		]);
		expect(api.getKey()).toEqual(['tenant', 'demo']);
	});

	test('the session scope reads through the session client', async () => {
		const seen: unknown[] = [];
		const api = router('demo', {
			marker: session.query<string>({
				fetch: (client) => {
					seen.push(client);
					return Promise.resolve('ok');
				},
			}),
		});

		await expect(api.marker.fetcher()).resolves.toBe('ok');
		expect(seen).toEqual([mocks.sessionClient]);
	});

	test('an empty response is a failure, never undefined data', async () => {
		const api = router('demo', {
			empty: session.query<string>({ fetch: () => Promise.resolve(undefined) }),
		});

		await expect(api.empty.fetcher()).rejects.toThrow('result was empty');
	});

	test('an infinite query reads through its scope client, forwards its page param and rejects an empty page', async () => {
		const seen: unknown[] = [];
		const api = router(['tenant', 'demo'], {
			pages: tenantScope.infiniteQuery<
				string,
				{ id: string },
				string | undefined
			>({
				resource: 'demo pages',
				fetch: (client, { id }, { pageParam }) => {
					seen.push(client);
					return Promise.resolve(
						typeof pageParam === 'string' ? `${id}:${pageParam}` : id,
					);
				},
				initialPageParam: undefined,
				getNextPageParam: () => undefined,
			}),
			empty: tenantScope.infiniteQuery<
				string,
				{ id: string },
				string | undefined
			>({
				resource: 'demo pages',
				fetch: () => Promise.resolve(undefined),
				initialPageParam: undefined,
				getNextPageParam: () => undefined,
			}),
		});
		const context = {
			client: new QueryClient(),
			queryKey: ['tenant', 'demo', 'pages'],
			signal: new AbortController().signal,
			pageParam: 'cursor-1',
		};

		await expect(api.pages.fetcher({ id: '1' }, context)).resolves.toBe(
			'1:cursor-1',
		);
		expect(seen).toEqual([mocks.tenantScopeClient]);
		await expect(api.empty.fetcher({ id: '1' }, context)).rejects.toThrow(
			'demo pages result was empty',
		);
	});

	test('a mutation runs through its scope client, keyed by its leaf', async () => {
		const seen: unknown[] = [];
		const api = router(['tenant', 'demo'], {
			save: tenantScope.mutation<string, { id: string }>({
				run: (client, { id }) => {
					seen.push(client);
					return Promise.resolve(id);
				},
				meta: { silentSuccess: true },
			}),
		});

		await expect(api.save.mutationFn({ id: '1' })).resolves.toBe('1');
		expect(seen).toEqual([mocks.tenantScopeClient]);
		expect(api.save.getKey()).toEqual(['tenant', 'demo', 'save']);
	});

	test('the tenant scope reads through the client of the leaf tenantId', async () => {
		const seen: unknown[] = [];
		const api = router(['tenant', 'demo'], {
			read: tenant.query<string, { tenantId: string }>({
				fetch: (client, { tenantId }) => {
					seen.push(client);
					return Promise.resolve(tenantId);
				},
			}),
			save: tenant.mutation<string, { tenantId: string }>({
				run: (client, { tenantId }) => {
					seen.push(client);
					return Promise.resolve(tenantId);
				},
				meta: { silentSuccess: true },
			}),
		});

		await api.read.fetcher({ tenantId: 'a' });
		await api.read.fetcher({ tenantId: 'b' });
		await api.save.mutationFn({ tenantId: 'a' });
		expect(seen).toEqual([
			{ marker: 'tenant:a' },
			{ marker: 'tenant:b' },
			{ marker: 'tenant:a' },
		]);
	});
});
