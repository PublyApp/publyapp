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
	list: vi.fn<() => Promise<object>>(),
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
	useAggregatorAccountsQuery,
	useImportAggregatorAccountsMutation,
	useIsResyncing,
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

const problem = (
	status: number,
	translationKey: string,
	extra: Record<string, unknown> = {},
) =>
	Object.assign(new Error(translationKey), {
		status,
		translationKey,
		...extra,
	});

// What the API sends for a ticked page that is gone: the ids it refuses.
const refusing = (...ids: string[]) =>
	problem(422, 'aggregator-account-not-importable', {
		errors: {
			aggregatorAccountIds: ids.map(
				(id) =>
					`'${id}' is not in this organisation's list, or cannot be imported yet.`,
			),
		},
	});

beforeEach(() => {
	vi.clearAllMocks();
	queryClient = new QueryClient();
	mocks.post.mockResolvedValue({});
	mocks.getOrCreateClient.mockReturnValue({
		aggregators: {
			byKind: (kind: string) => ({
				importEscaped: { post: mocks.post },
				accounts: { get: mocks.list },
				kind,
			}),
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

	test('ItShouldNotReloadTheListAfterARefusalThatLeavesItUnchanged', async () => {
		const listKey = aggregatorAccountsQueryOptions.queryKey({
			tenantId,
			kind: 'zernio',
		});
		queryClient.setQueryData(listKey, { accounts: [] });
		const spy = vi.spyOn(queryClient, 'invalidateQueries');
		for (const failure of [
			problem(429, 'too-many-requests'),
			problem(503, 'provider-unreachable'),
			problem(400, 'aggregator-key-refused'),
			problem(409, 'aggregator-account-already-connected'),
		]) {
			mocks.post.mockRejectedValueOnce(failure);
			const { result } = renderHook(
				() => useImportAggregatorAccountsMutation(),
				{ wrapper },
			);
			result.current.mutate(input());
			await waitFor(() => expect(result.current.isError).toBe(true));
		}

		expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(false);
		expect(spy).not.toHaveBeenCalled();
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
		mocks.post.mockRejectedValue(refusing('a2'));
		const { result } = renderHook(() => useImportAggregatorAccountsMutation(), {
			wrapper,
		});

		result.current.mutate(input(['a1', 'a2']));

		await waitFor(() => expect(result.current.isError).toBe(true));
		// Only the page the API names is accused, not every ticked one.
		expect(mocks.toast).toHaveBeenCalledWith(
			'error',
			'aggregator-import-not-importable',
			'settings',
			{ name: 'Zernio', accounts: 'Page a2' },
		);
		expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
	});

	test('ItShouldNotAccuseEveryPageWhenTheApiDoesNotSayWhichIsGone', async () => {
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
			'aggregator-import-not-importable-some',
			'settings',
			{ name: 'Zernio', accounts: '' },
		);
	});

	test('ItShouldNameTheAccountsAlreadyConnectedDirectly', async () => {
		mocks.post.mockRejectedValue(
			problem(409, 'aggregator-account-already-connected'),
		);
		const { result } = renderHook(() => useImportAggregatorAccountsMutation(), {
			wrapper,
		});

		result.current.mutate(input(['a1', 'a2']));

		await waitFor(() => expect(result.current.isError).toBe(true));
		expect(mocks.toast).toHaveBeenCalledWith(
			'error',
			'aggregator-import-already-connected-some',
			'settings',
			{ name: 'Zernio', accounts: '' },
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
		mocks.post.mockRejectedValue(refusing('a1'));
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

	test('ItShouldKeepTheProgressOfAReSyncWhenTheMenuThatStartedItIsGone', async () => {
		let release: () => void = () => undefined;
		mocks.post.mockReturnValue(
			new Promise((resolve) => {
				release = () => resolve({});
			}),
		);
		const starter = renderHook(() => useResyncAggregatorAccountMutation(), {
			wrapper,
		});
		starter.result.current.mutate(input(['a1']));
		starter.unmount();

		// A fresh menu, opened later, still sees the account as being re-synced.
		const reopened = renderHook(
			() => ({ a1: useIsResyncing('a1'), a2: useIsResyncing('a2') }),
			{ wrapper },
		);

		await waitFor(() => expect(reopened.result.current.a1).toBe(true));
		expect(reopened.result.current.a2).toBe(false);
		release();
		await waitFor(() => expect(reopened.result.current.a1).toBe(false));
		expect(mocks.toast).toHaveBeenCalledWith(
			'success',
			'aggregator-resync-done',
			'settings',
			{ name: 'Zernio' },
		);
	});

	test('ItShouldKeepTheListAlreadyShownWhenItsReloadFails', async () => {
		queryClient.setDefaultOptions({ queries: { retry: false } });
		queryClient.setQueryData(
			aggregatorAccountsQueryOptions.queryKey({ tenantId, kind: 'zernio' }),
			{ accounts: [{ aggregatorAccountId: 'a1' }] },
		);
		mocks.list.mockRejectedValue(problem(429, 'too-many-requests'));
		const { result } = renderHook(
			() =>
				useAggregatorAccountsQuery({ tenantId, kind: 'zernio', enabled: true }),
			{ wrapper },
		);

		await waitFor(() => expect(mocks.list).toHaveBeenCalled());
		await waitFor(() => expect(result.current.isFetching).toBe(false));
		expect(result.current.isError).toBe(false);
		expect(result.current.data?.accounts).toHaveLength(1);
	});
});
