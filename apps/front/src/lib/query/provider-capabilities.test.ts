/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
type GetCapabilities = (config?: unknown) => Promise<object | undefined>;

const mocks = vi.hoisted(() => ({
	get: vi.fn<GetCapabilities>(),
	getOrCreateClient: vi.fn<
		(tenantId: string) => {
			publishing: { capabilities: { get: GetCapabilities } };
		}
	>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateClient: mocks.getOrCreateClient,
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

// eslint-disable-next-line import/first -- must follow the vi.mock call above
import {
	providerCapabilitiesApi,
	toDisabledProviders,
	useDisabledProviders,
} from '~/lib/query/provider-capabilities';

import type { GetProviderCapabilitiesForTenantResponse } from '@org/client-ts/models/index';

const asResponse = (items: unknown): GetProviderCapabilitiesForTenantResponse =>
	structuredClone({ items }) as GetProviderCapabilitiesForTenantResponse;

beforeEach(() => {
	mocks.get.mockReset();
	mocks.getOrCreateClient.mockReset();
	mocks.getOrCreateClient.mockReturnValue({
		publishing: { capabilities: { get: mocks.get } },
	});
});

describe('providerCapabilitiesApi.capabilities', () => {
	test('keys one cache entry per workspace tenant', () => {
		expect(
			providerCapabilitiesApi.capabilities.getKey({ tenantId: 'tenant-42' }),
		).toEqual([
			'tenant',
			'provider-capabilities',
			'capabilities',
			{ tenantId: 'tenant-42' },
		]);
	});

	test('reads the answer through the client of the leaf tenantId', async () => {
		const answer = asResponse([{ provider: 'mastodon', enabled: false }]);
		mocks.get.mockResolvedValue(answer);

		const result = await new QueryClient().query(
			providerCapabilitiesApi.capabilities.getFetchOptions({
				tenantId: 'tenant-42',
			}),
		);

		expect(mocks.getOrCreateClient).toHaveBeenCalledWith('tenant-42');
		expect(mocks.get).toHaveBeenCalledTimes(1);
		expect(result).toEqual(answer);
	});

	test('throws the capabilities-specific cause when the API returns nothing', async () => {
		mocks.get.mockResolvedValue(undefined);

		await expect(
			new QueryClient().query(
				providerCapabilitiesApi.capabilities.getFetchOptions({
					tenantId: 'tenant-42',
				}),
			),
		).rejects.toThrow('provider capabilities result was empty');
	});
});

describe('toDisabledProviders', () => {
	test('collects only the providers the operator switched off', () => {
		const disabled = toDisabledProviders(
			asResponse([
				{ provider: 'bluesky', enabled: true },
				{ provider: 'mastodon', enabled: false },
				{ provider: 'pixelfed', enabled: false },
			]),
		);

		expect([...disabled].sort()).toEqual(['mastodon', 'pixelfed']);
	});

	test('hides nothing while there is no answer', () => {
		expect(toDisabledProviders(undefined).size).toBe(0);
		expect(toDisabledProviders(null).size).toBe(0);
		expect(toDisabledProviders(asResponse([null, { provider: 3 }])).size).toBe(
			0,
		);
	});

	test('ignores an entry whose enabled flag is missing', () => {
		expect(
			toDisabledProviders(asResponse([{ provider: 'mastodon' }])).size,
		).toBe(0);
	});
});

describe('useDisabledProviders', () => {
	const wrapperFor = (client: QueryClient) => {
		const Wrapper = ({ children }: { children: ReactNode }) =>
			createElement(QueryClientProvider, { client }, children);
		return Wrapper;
	};

	test('serves no tenant without throwing and without a request', () => {
		const client = new QueryClient();
		const { result } = renderHook(() => useDisabledProviders(null), {
			wrapper: wrapperFor(client),
		});

		expect(result.current.size).toBe(0);
		expect(mocks.getOrCreateClient).not.toHaveBeenCalled();
		expect(mocks.get).not.toHaveBeenCalled();
	});

	test('returns the same set across renders while the answer is unchanged', async () => {
		mocks.get.mockResolvedValue(
			asResponse([{ provider: 'mastodon', enabled: false }]),
		);
		const client = new QueryClient();
		const { result, rerender } = renderHook(() => useDisabledProviders('t1'), {
			wrapper: wrapperFor(client),
		});

		await waitFor(() => expect(result.current.has('mastodon')).toBe(true));
		const first = result.current;
		rerender();

		expect(result.current).toBe(first);
		expect(mocks.getOrCreateClient).toHaveBeenCalledWith('t1');
	});
});
