import type {
	UntypedArray,
	UntypedString,
} from '@microsoft/kiota-abstractions';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
/**
 * @vitest-environment jsdom
 */
import { createInstance } from 'i18next';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import resourceEN from '~/i18n/locales/en';
import resourceFR from '~/i18n/locales/fr';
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
				values: Record<string, string | number>,
			) => void
		>(),
	post: vi.fn<(body: ImportAggregatorAccountsBody) => Promise<object>>(),
	list: vi.fn<() => Promise<object>>(),
	remove: vi.fn<() => Promise<object>>(),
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
	aggregatorsApi,
	useImportAggregatorAccountsMutation,
	useIsResyncing,
	useRemoveAggregatorKeyMutation,
	useResyncAggregatorAccountMutation,
} from './aggregators';
// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { needsReconnectAccountsApi } from './needs-reconnect-accounts';
// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { socialAccountsApi } from './social-accounts';
// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { tenantPublishTargetsApi } from './tenant-publish-targets';

const tenantId = '11111111-1111-1111-1111-111111111111';

let queryClient = new QueryClient();
const wrapper = ({ children }: { children: ReactNode }) => (
	<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

const idsOf = (body: ImportAggregatorAccountsBody): string[] =>
	(body.aggregatorAccountIds as UntypedArray | undefined)
		?.getValue()
		.map((node) => (node as UntypedString).getValue()) ?? [];

const answerOf = (
	ids: string[],
	status: string,
	failureReason: string | null = null,
) => ({
	accounts: ids.map((id) => ({
		externalAccountId: id,
		displayHandle: `Page ${id}`,
		status,
		failureReason,
	})),
});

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
	// By default every chosen page comes back usable, as the API answers.
	mocks.post.mockImplementation((body) =>
		Promise.resolve(answerOf(idsOf(body), 'active')),
	);
	mocks.getOrCreateClient.mockReturnValue({
		aggregators: {
			byKind: (kind: string) => ({
				importEscaped: { post: mocks.post },
				accounts: { get: mocks.list },
				connection: { delete: mocks.remove },
				kind,
			}),
		},
	});
});

describe('useRemoveAggregatorKeyMutation', () => {
	test.each([
		['aggregator-connection-removed-success', []],
		[
			'aggregator-connection-removed-webhook-kept',
			[['error', 'aggregator-webhook-kept', 'common', { name: 'Zernio' }]],
		],
	])(
		'ItShouldSayTheAggregatorKeptItsWebhookOnlyWhenItDid %s',
		async (key, toasts) => {
			mocks.remove.mockResolvedValue({ key });
			const { result } = renderHook(() => useRemoveAggregatorKeyMutation(), {
				wrapper,
			});

			await result.current.mutateAsync({
				tenantId,
				kind: 'zernio',
				aggregatorName: 'Zernio',
			});

			expect(mocks.toast.mock.calls).toEqual(toasts);
		},
	);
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
		expect(body ? idsOf(body) : []).toEqual(['a1', 'a2']);
	});

	test('ItShouldRefreshTheListingTheAccountsTheComposerTargetsAndTheBanner', async () => {
		const spy = vi.spyOn(queryClient, 'invalidateQueries');
		const { result } = renderHook(() => useImportAggregatorAccountsMutation(), {
			wrapper,
		});

		result.current.mutate(input());

		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		const keys = spy.mock.calls.map(([filters]) => filters?.queryKey);
		expect(keys).toContainEqual(aggregatorsApi.getKey());
		expect(keys).toContainEqual(socialAccountsApi.list.getKey());
		expect(keys).toContainEqual(
			tenantPublishTargetsApi.publishTargets.getKey({ tenantId }),
		);
		expect(keys).toContainEqual(needsReconnectAccountsApi.list.getKey());
	});

	test('ItShouldMakeTheComposerEntryOfADraftsPageStaleAtOnce', async () => {
		const composerKey = tenantPublishTargetsApi.publishTargets.getKey({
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
		const listKey = aggregatorsApi.accounts.getKey({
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
			'common',
			{ name: 'Zernio', accounts: 'Page a1' },
		);
	});

	test('ItShouldReloadTheListAndLeaveTheNamedPageToItsRowWhenAChosenOneLeftTheList', async () => {
		const listKey = aggregatorsApi.accounts.getKey({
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
		// The panel shows the named page on its own row: no toast says it a second time.
		expect(mocks.toast).not.toHaveBeenCalled();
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
			'common',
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
			'common',
			{ name: 'Zernio', accounts: '' },
		);
	});
});

describe('import outcome', () => {
	test('ItShouldAnnounceTheImportOnlyWhenEveryPageIsUsable', async () => {
		const { result } = renderHook(() => useImportAggregatorAccountsMutation(), {
			wrapper,
		});

		result.current.mutate(input(['a1', 'a2']));

		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		expect(mocks.toast).toHaveBeenCalledWith(
			'success',
			'aggregator-accounts-imported',
			'common',
			{ name: 'Zernio', accounts: 'Page a1, Page a2' },
		);
	});

	test('ItShouldSayTheNumberInsteadOfEveryNameWhenManyPagesAreImported', async () => {
		const { result } = renderHook(() => useImportAggregatorAccountsMutation(), {
			wrapper,
		});

		result.current.mutate(input(['a1', 'a2', 'a3', 'a4']));

		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		const [, key, ns, values] = mocks.toast.mock.calls.at(-1) ?? [];
		expect(key).toBe('aggregator-accounts-imported-count');
		// The real catalogues word it: a count given as text would show the raw key.
		const wordings = [
			['fr', resourceFR, '4 comptes importés depuis Zernio.'],
			['en', resourceEN, '4 accounts imported from Zernio.'],
		] as const;
		for (const [lng, resources, text] of wordings) {
			const i18n = createInstance();
			await i18n.init({
				lng,
				resources: { [lng]: { common: resources.common } },
				interpolation: { escapeValue: false },
			});
			expect(i18n.t(key as string, { ns, ...values })).toBe(text);
		}
	});

	test('ItShouldNameTheImportedPageThatCannotPublishInsteadOfAnnouncingSuccess', async () => {
		mocks.post.mockResolvedValue({
			accounts: [
				...answerOf(['a1'], 'active').accounts,
				...answerOf(['a2'], 'needs_reconnect', 'aggregator_cannot_post')
					.accounts,
			],
		});
		const { result } = renderHook(() => useImportAggregatorAccountsMutation(), {
			wrapper,
		});

		result.current.mutate(input(['a1', 'a2']));

		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		// Both things are said: the page that works, and the one that does not.
		expect(mocks.toast).toHaveBeenCalledWith(
			'success',
			'aggregator-accounts-imported',
			'common',
			{ name: 'Zernio', accounts: 'Page a1' },
		);
		expect(mocks.toast).toHaveBeenCalledWith(
			'error',
			'aggregator-outcome-cannot-post',
			'common',
			{ name: 'Zernio', accounts: 'Page a2' },
		);
	});
});

describe('useResyncAggregatorAccountMutation', () => {
	test('ItShouldSayItWorksAgainWhenTheAnswerIsActive', async () => {
		const { result } = renderHook(() => useResyncAggregatorAccountMutation(), {
			wrapper,
		});

		result.current.mutate(input());

		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		expect(mocks.toast).toHaveBeenCalledWith(
			'success',
			'aggregator-resync-no-problem',
			'common',
			{ name: 'Zernio', accounts: 'Page a1' },
		);
	});

	test.each([
		['aggregator_needs_reconnection', 'aggregator-outcome-needs-reconnection'],
		['aggregator_cannot_post', 'aggregator-outcome-cannot-post'],
		['a_code_from_the_future', 'aggregator-outcome-unknown'],
	])(
		'ItShouldNotCallAReSyncThatStaysBrokenASuccess (%s)',
		async (failureReason, textKey) => {
			mocks.post.mockResolvedValue(
				answerOf(['a1'], 'needs_reconnect', failureReason),
			);
			const { result } = renderHook(
				() => useResyncAggregatorAccountMutation(),
				{
					wrapper,
				},
			);

			result.current.mutate(input());

			await waitFor(() => expect(result.current.isSuccess).toBe(true));
			expect(mocks.toast).toHaveBeenCalledWith('error', textKey, 'common', {
				name: 'Zernio',
				accounts: 'Page a1',
			});
			expect(mocks.toast).not.toHaveBeenCalledWith(
				'success',
				expect.anything(),
				expect.anything(),
				expect.anything(),
			);
		},
	);

	test('ItShouldNeverCallItASuccessWhenThePageIsMissingFromTheAnswer', async () => {
		mocks.post.mockResolvedValue({ accounts: [] });
		const { result } = renderHook(() => useResyncAggregatorAccountMutation(), {
			wrapper,
		});

		result.current.mutate(input());

		await waitFor(() => expect(result.current.isSuccess).toBe(true));
		expect(mocks.toast).toHaveBeenCalledWith(
			'error',
			'aggregator-outcome-unknown',
			'common',
			{ name: 'Zernio', accounts: 'Page a1' },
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
			'common',
			{ name: 'Zernio', accounts: 'Page a1' },
		);
	});

	test('ItShouldKeepTheProgressOfAReSyncWhenTheMenuThatStartedItIsGone', async () => {
		let release: () => void = () => undefined;
		mocks.post.mockReturnValue(
			new Promise((resolve) => {
				release = () => resolve(answerOf(['a1'], 'active'));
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
			'aggregator-resync-no-problem',
			'common',
			{ name: 'Zernio', accounts: 'Page a1' },
		);
	});
});
