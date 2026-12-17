import type {
	UntypedArray,
	UntypedString,
} from '@microsoft/kiota-abstractions';
/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { StubApiClient } from '~/test-helpers/stub-api-client';

import type { ImportAggregatorAccountsBody } from '@org/client-ts/models/index';

const mocks = vi.hoisted(() => ({
	getOrCreateClient: vi.fn<(tenantId: string) => StubApiClient>(),
	toastFailure:
		vi.fn<(key: string, ns: string, values: Record<string, string>) => void>(),
	post: vi.fn<(body: ImportAggregatorAccountsBody) => Promise<object>>(),
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	toastTranslatedFailure: mocks.toastFailure,
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({ getOrCreateClient: mocks.getOrCreateClient }),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

// eslint-disable-next-line import/first -- must follow the vi.mock call above
import {
	aggregatorsQueryOptions,
	useImportAggregatorAccountsMutation,
} from './aggregators';
// eslint-disable-next-line import/first -- must follow the vi.mock call above
import { needsReconnectAccountsQueryOptions } from './needs-reconnect-accounts';
// eslint-disable-next-line import/first -- must follow the vi.mock call above
import { socialAccountsQueryOptions } from './social-accounts';
// eslint-disable-next-line import/first -- must follow the vi.mock call above
import { tenantPublishTargetsQueryOptions } from './tenant-publish-targets';

const tenantId = '11111111-1111-1111-1111-111111111111';

const queryClient = new QueryClient();
const wrapper = ({ children }: { children: ReactNode }) => (
	<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

beforeEach(() => {
	vi.clearAllMocks();
	mocks.post.mockResolvedValue({});
	mocks.getOrCreateClient.mockReturnValue({
		aggregators: {
			byKind: (kind: string) => ({ importEscaped: { post: mocks.post }, kind }),
		},
	});
});

describe('useImportAggregatorAccountsMutation', () => {
	test('ItShouldPostTheChosenIdsToTheKindsImportRoute', async () => {
		const { result } = renderHook(() => useImportAggregatorAccountsMutation(), {
			wrapper,
		});

		result.current.mutate({
			tenantId,
			kind: 'zernio',
			accountIds: ['a1', 'a2'],
			aggregatorName: 'Zernio',
		});

		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		expect(mocks.getOrCreateClient).toHaveBeenCalledWith(tenantId);
		const [body] = mocks.post.mock.calls[0] ?? [];
		const ids = (body?.aggregatorAccountIds as UntypedArray | undefined)
			?.getValue()
			.map((node) => (node as UntypedString).getValue());
		expect(ids).toEqual(['a1', 'a2']);
	});

	test('ItShouldRefreshTheListingTheAccountsTheComposerTargetsAndTheBanner', async () => {
		const spy = vi.spyOn(queryClient, 'invalidateQueries');
		const { result } = renderHook(() => useImportAggregatorAccountsMutation(), {
			wrapper,
		});

		result.current.mutate({
			tenantId,
			kind: 'zernio',
			accountIds: ['a1'],
			aggregatorName: 'Zernio',
		});

		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		const keys = spy.mock.calls.map(([filters]) => filters?.queryKey);
		expect(keys).toContainEqual(aggregatorsQueryOptions.queryKey({ tenantId }));
		expect(keys).toContainEqual(
			socialAccountsQueryOptions.queryKey({ tenantId }),
		);
		expect(keys).toContainEqual(
			tenantPublishTargetsQueryOptions.queryKey({ tenantId }),
		);
		expect(keys).toContainEqual(
			needsReconnectAccountsQueryOptions.queryKey({ tenantId }),
		);
	});

	test('ItShouldRefreshNothingWhenTheImportIsRefused', async () => {
		const spy = vi.spyOn(queryClient, 'invalidateQueries');
		mocks.post.mockRejectedValue(new Error('refused'));
		const { result } = renderHook(() => useImportAggregatorAccountsMutation(), {
			wrapper,
		});

		result.current.mutate({
			tenantId,
			kind: 'zernio',
			accountIds: ['a1'],
			aggregatorName: 'Zernio',
		});

		await waitFor(() => expect(result.current.isError).toBe(true));
		expect(spy).not.toHaveBeenCalled();
	});

	test('ItShouldNameTheAggregatorWhenItCannotBeReached', async () => {
		mocks.post.mockRejectedValue(
			Object.assign(new Error('down'), {
				status: 503,
				responseStatusCode: 503,
				translationKey: 'provider-unreachable',
			}),
		);
		const { result } = renderHook(() => useImportAggregatorAccountsMutation(), {
			wrapper,
		});

		result.current.mutate({
			tenantId,
			kind: 'zernio',
			accountIds: ['a1'],
			aggregatorName: 'Zernio',
		});

		await waitFor(() => expect(result.current.isError).toBe(true));
		expect(mocks.toastFailure).toHaveBeenCalledWith(
			'aggregator-accounts-unreachable',
			'settings',
			{ name: 'Zernio' },
		);
	});
});
