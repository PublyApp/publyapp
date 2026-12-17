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
	toast:
		vi.fn<
			(
				method: string,
				key: string,
				ns: string,
				values: Record<string, string>,
			) => void
		>(),
	post: vi.fn<(body: ImportAggregatorAccountsBody) => Promise<object>>(),
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	toastTranslated: mocks.toast,
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({ getOrCreateClient: mocks.getOrCreateClient }),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import {
	aggregatorAccountsQueryOptions,
	aggregatorsQueryOptions,
	useImportAggregatorAccountsMutation,
	useResyncAggregatorAccountMutation,
} from './aggregators';
// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { needsReconnectAccountsQueryOptions } from './needs-reconnect-accounts';
// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { socialAccountsQueryOptions } from './social-accounts';
// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { tenantPublishTargetsQueryOptions } from './tenant-publish-targets';

const tenantId = '11111111-1111-1111-1111-111111111111';

let queryClient = new QueryClient();
const wrapper = ({ children }: { children: ReactNode }) => (
	<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

const input = (ids: string[] = ['a1']) => ({
	tenantId,
	kind: 'zernio',
	aggregatorName: 'Zernio',
	accounts: ids.map((id) => ({ id, label: `Page ${id}` })),
});

const problem = (status: number, translationKey: string) =>
	Object.assign(new Error(translationKey), { status, translationKey });

beforeEach(() => {
	vi.clearAllMocks();
	queryClient = new QueryClient();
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

		result.current.mutate(input(['a1', 'a2']));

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

		result.current.mutate(input());

		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		const keys = spy.mock.calls.map(([filters]) => filters?.queryKey);
		expect(keys).toContainEqual(aggregatorsQueryOptions.queryKey({ tenantId }));
		expect(keys).toContainEqual(
			socialAccountsQueryOptions.queryKey({ tenantId }),
		);
		expect(keys).toContainEqual([
			...tenantPublishTargetsQueryOptions.queryKey({ tenantId }),
		]);
		expect(keys).toContainEqual(
			needsReconnectAccountsQueryOptions.queryKey({ tenantId }),
		);
	});

	test('ItShouldMakeTheComposerEntryOfADraftsPageStaleAtOnce', async () => {
		const composerKey = tenantPublishTargetsQueryOptions.queryKey({
			tenantId,
			projectId: null,
		});
		queryClient.setQueryData(composerKey, { items: [] });
		const { result } = renderHook(() => useImportAggregatorAccountsMutation(), {
			wrapper,
		});

		result.current.mutate(input());

		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		expect(queryClient.getQueryState(composerKey)?.isInvalidated).toBe(true);
	});

	test('ItShouldRefreshNothingWhenTheImportIsRefusedExceptTheListing', async () => {
		const spy = vi.spyOn(queryClient, 'invalidateQueries');
		mocks.post.mockRejectedValue(new Error('refused'));
		const { result } = renderHook(() => useImportAggregatorAccountsMutation(), {
			wrapper,
		});

		result.current.mutate(input());

		await waitFor(() => expect(result.current.isError).toBe(true));
		const keys = spy.mock.calls.map(([filters]) => filters?.queryKey);
		expect(keys).toEqual([aggregatorsQueryOptions.queryKey({ tenantId })]);
	});

	test('ItShouldNameTheAggregatorWhenItCannotBeReached', async () => {
		mocks.post.mockRejectedValue(problem(503, 'provider-unreachable'));
		const { result } = renderHook(() => useImportAggregatorAccountsMutation(), {
			wrapper,
		});

		result.current.mutate(input());

		await waitFor(() => expect(result.current.isError).toBe(true));
		expect(mocks.toast).toHaveBeenCalledWith(
			'error',
			'aggregator-accounts-unreachable',
			'settings',
			{ name: 'Zernio', accounts: 'Page a1' },
		);
	});

	test('ItShouldNameTheAccountsAndReloadTheListWhenAChosenOneLeftTheList', async () => {
		const listKey = aggregatorAccountsQueryOptions.queryKey({
			tenantId,
			kind: 'zernio',
		});
		queryClient.setQueryData(listKey, { accounts: [] });
		mocks.post.mockRejectedValue(
			problem(422, 'aggregator-account-not-importable'),
		);
		const { result } = renderHook(() => useImportAggregatorAccountsMutation(), {
			wrapper,
		});

		result.current.mutate(input(['a1', 'a2']));

		await waitFor(() => expect(result.current.isError).toBe(true));
		expect(mocks.toast).toHaveBeenCalledWith(
			'error',
			'aggregator-import-not-importable',
			'settings',
			{ name: 'Zernio', accounts: 'Page a1, Page a2' },
		);
		expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
	});

	test('ItShouldNameTheAccountsAlreadyConnectedDirectly', async () => {
		mocks.post.mockRejectedValue(
			problem(409, 'aggregator-account-already-connected'),
		);
		const { result } = renderHook(() => useImportAggregatorAccountsMutation(), {
			wrapper,
		});

		result.current.mutate(input());

		await waitFor(() => expect(result.current.isError).toBe(true));
		expect(mocks.toast).toHaveBeenCalledWith(
			'error',
			'aggregator-import-already-connected',
			'settings',
			{ name: 'Zernio', accounts: 'Page a1' },
		);
	});
});

describe('useResyncAggregatorAccountMutation', () => {
	test('ItShouldNeverClaimAFullRepairOnSuccess', async () => {
		const { result } = renderHook(() => useResyncAggregatorAccountMutation(), {
			wrapper,
		});

		result.current.mutate(input());

		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		expect(mocks.toast).toHaveBeenCalledWith(
			'success',
			'aggregator-resync-done',
			'settings',
			{ name: 'Zernio' },
		);
	});

	test('ItShouldTellToReconnectInTheAggregatorWhenThePageIsNoLongerListed', async () => {
		mocks.post.mockRejectedValue(
			problem(422, 'aggregator-account-not-importable'),
		);
		const { result } = renderHook(() => useResyncAggregatorAccountMutation(), {
			wrapper,
		});

		result.current.mutate(input());

		await waitFor(() => expect(result.current.isError).toBe(true));
		expect(mocks.toast).toHaveBeenCalledWith(
			'error',
			'aggregator-resync-not-listed',
			'settings',
			{ name: 'Zernio', accounts: 'Page a1' },
		);
	});
});
