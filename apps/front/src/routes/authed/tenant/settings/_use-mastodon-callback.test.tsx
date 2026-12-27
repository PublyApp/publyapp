/**
 * @vitest-environment jsdom
 */
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

type SearchMock = { code?: string; state?: string; error?: string };

const mocks = vi.hoisted(() => ({
	search: {} as SearchMock,
	navigate: vi
		.fn<
			(options: {
				to: string;
				search: object;
				replace: boolean;
			}) => Promise<void>
		>()
		// Like the router's navigate, resolves once the navigation is done.
		.mockResolvedValue(undefined),
	complete:
		vi.fn<
			(input: {
				tenantId: string;
				code: string;
				state: string;
			}) => Promise<void>
		>(),
}));

vi.mock('@tanstack/react-router', () => ({
	useSearch: () => mocks.search,
	useNavigate: () => mocks.navigate,
}));
vi.mock('~/lib/query/mastodon-connect', () => ({
	useCompleteMastodonConnectMutation: () => ({
		mutateAsync: mocks.complete,
	}),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { useMastodonCallback } from './_use-mastodon-callback';

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	mocks.search = {};
});

describe('useMastodonCallback', () => {
	test('ItShouldCompleteTheConnectOnceAndClearTheQueryString', async () => {
		mocks.search = { code: 'c1', state: 's1' };
		mocks.complete.mockResolvedValue(undefined);

		const { rerender } = renderHook(() => useMastodonCallback('t1'));
		rerender();

		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
		expect(mocks.complete).toHaveBeenCalledTimes(1);
		expect(mocks.complete).toHaveBeenCalledWith({
			tenantId: 't1',
			code: 'c1',
			state: 's1',
		});
		expect(mocks.navigate).toHaveBeenCalledWith(
			expect.objectContaining({ search: {}, replace: true }),
		);
	});

	test('ItShouldStillClearTheQueryStringWhenTheCompletionFails', async () => {
		mocks.search = { code: 'c1', state: 'used' };
		mocks.complete.mockRejectedValue(new Error('invalid state'));

		renderHook(() => useMastodonCallback('t1'));

		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
	});

	test('ItShouldOnlyClearWhenTheUserDeclinedOnTheInstance', async () => {
		mocks.search = { error: 'access_denied', state: 's1' };

		const { result } = renderHook(() => useMastodonCallback('t1'));

		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
		expect(mocks.complete).not.toHaveBeenCalled();
		await waitFor(() => expect(result.current.denied).toBe(true));
	});

	test('ItShouldReportAReconnectThatCameBackAsAnotherAccount', async () => {
		mocks.search = { code: 'c1', state: 's1' };
		mocks.complete.mockRejectedValue({
			status: 422,
			translationKey: 'mastodon-reconnect-account-mismatch',
			errors: { state: ['You signed in with a different account.'] },
			// Kiota binds the standard `instance` member to a property; only the
			// non-standard members land in additionalData.
			instance: '/social-accounts/mastodon/callback',
			additionalData: {
				expectedHandle: 'alice@social.example',
				actualHandle: 'bob@social.example',
				provider: 'mastodon',
				instanceHost: 'social.example',
			},
		});

		const { result } = renderHook(() => useMastodonCallback('t1'));

		await waitFor(() =>
			expect(result.current.mismatch).toEqual({
				expectedHandle: 'alice@social.example',
				actualHandle: 'bob@social.example',
				provider: 'mastodon',
				instance: 'social.example',
			}),
		);
		expect(mocks.navigate).toHaveBeenCalledTimes(1);
		act(() => result.current.dismissMismatch());
		expect(result.current.mismatch).toBeNull();
	});

	test('ItShouldNotReportOtherFailuresAsAMismatch', async () => {
		mocks.search = { code: 'c1', state: 's1' };
		mocks.complete.mockRejectedValue({
			status: 422,
			translationKey: 'mastodon-oauth-state-invalid',
		});

		const { result } = renderHook(() => useMastodonCallback('t1'));

		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
		expect(result.current.mismatch).toBeNull();
	});

	test('ItShouldNotNavigateWhenTheAnswerComesAfterLeavingThePage', async () => {
		mocks.search = { code: 'c1', state: 's1' };
		let answer: () => void = () => undefined;
		mocks.complete.mockReturnValue(
			new Promise<void>((resolve) => {
				answer = resolve;
			}),
		);

		const { unmount } = renderHook(() => useMastodonCallback('t1'));
		await waitFor(() => expect(mocks.complete).toHaveBeenCalledTimes(1));
		unmount();
		answer();
		await Promise.resolve();
		await Promise.resolve();

		expect(mocks.navigate).not.toHaveBeenCalled();
	});

	test('ItShouldDoNothingWithoutACallbackOrBeforeTheTenantResolves', () => {
		renderHook(() => useMastodonCallback('t1'));
		mocks.search = { code: 'c1', state: 's1' };
		renderHook(() => useMastodonCallback(null));

		expect(mocks.complete).not.toHaveBeenCalled();
		expect(mocks.navigate).not.toHaveBeenCalled();
	});
});
