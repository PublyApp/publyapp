/** @vitest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { LogMeta } from '@org/shared-ts/lib/logger/logger.types';

vi.unmock('~/lib/hooks/use-logout');

const mocks = vi.hoisted(() => ({
	navigate:
		vi.fn<
			(options: {
				to: string;
				search?: Record<string, string | undefined>;
				replace?: boolean;
				ignoreBlocker?: boolean;
			}) => Promise<void>
		>(),
	clear: vi.fn<() => Promise<void>>(),
	queryClientClear: vi.fn<() => void>(),
	// What the cache knows and what the server answers about the current user.
	cachedUser: { current: null as { id: string } | null },
	whoAmI: vi.fn<() => Promise<{ id: string }>>(),
	leave: vi.fn<(navigate: unknown) => Promise<void>>(),
	leaving: { current: false },
	postBroadcast: vi.fn<(channelName: string, data: unknown) => void>(),
}));

vi.mock('@tanstack/react-router', () => ({
	useNavigate: () => mocks.navigate,
}));

vi.mock('@tanstack/react-query', async (importOriginal) => ({
	...(await importOriginal<typeof import('@tanstack/react-query')>()),
	useQueryClient: () => ({
		clear: mocks.queryClientClear,
		getQueryData: () => mocks.cachedUser.current ?? undefined,
		// The answer of the server, stored the way the real cache stores it.
		query: async () => {
			mocks.cachedUser.current = await mocks.whoAmI();
		},
	}),
}));

vi.mock('~/lib/tab-sync/leave-for-new-person', async (importOriginal) => ({
	...(await importOriginal<
		typeof import('~/lib/tab-sync/leave-for-new-person')
	>()),
	leaveForNewPerson: mocks.leave,
	leavingNow: () => mocks.leaving.current,
}));

vi.mock('@tanstack/react-start', () => ({
	useServerFn: (fn: unknown) => fn,
}));

vi.mock('~/lib/server/session-actions', () => ({
	clearSession: mocks.clear,
}));

vi.mock('~/lib/tab-sync/broadcast-sync', () => ({
	AUTH_SYNC_CHANNEL: 'publyapp:auth-sync',
	postBroadcast: mocks.postBroadcast,
}));

vi.mock('@org/shared-ts/lib/logger', () => ({
	logger: { error: vi.fn<(message: string, meta?: LogMeta) => void>() },
	toLogError: (error: unknown) =>
		error instanceof Error ? error : new Error(String(error)),
}));

import { SELECTED_TENANT_STORAGE_KEY } from '~/lib/session/selected-tenant-storage';
import { setShownPerson } from '~/lib/tab-sync/signed-in-person';

import { __resetLogoutInFlightForTests, useLogout } from './use-logout';

describe('useLogout', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		__resetLogoutInFlightForTests();
		mocks.clear.mockResolvedValue(undefined);
		mocks.navigate.mockResolvedValue(undefined);
		mocks.cachedUser.current = null;
		mocks.leaving.current = false;
		setShownPerson(null);
		mocks.whoAmI.mockRejectedValue(new Error('session over'));
		mocks.leave.mockResolvedValue(undefined);
		window.sessionStorage.clear();
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	test('clears the query cache and the server session, then navigates to /login without redirect_cause', async () => {
		const { result } = renderHook(() => useLogout());

		act(() => {
			result.current.logout();
		});

		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
		await waitFor(() =>
			expect(mocks.queryClientClear).toHaveBeenCalledTimes(1),
		);

		expect(mocks.clear).toHaveBeenCalledTimes(1);
		expect(mocks.navigate).toHaveBeenCalledWith({
			to: '/login',
			search: undefined,
			replace: true,
			ignoreBlocker: true,
		});
		expect(mocks.postBroadcast).toHaveBeenCalledWith('publyapp:auth-sync', {
			type: 'logout',
		});
	});

	test('clears the query cache only after navigation to /login has been initiated, not before (regression guard for 80a14aa5)', async () => {
		// Controllable navigate() promise: lets us assert the cache is still
		// untouched at the exact moment navigate() has been called but has not
		// yet settled, which a macrotask-based waitFor poll can't pin down on
		// its own (both the navigate-call and the cache-clear microtasks would
		// already have drained by the time the poll callback runs).
		let resolveNavigate: () => void = () => {};
		mocks.navigate.mockReturnValue(
			new Promise<void>((resolve) => {
				resolveNavigate = resolve;
			}),
		);

		const { result } = renderHook(() => useLogout());

		act(() => {
			result.current.logout();
		});

		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));

		// At the instant navigate() is invoked (and still unsettled) the cache
		// clear must not have run yet — otherwise still-mounted active queries
		// refetch against the now-cleared cache before the redirect takes
		// effect.
		expect(mocks.queryClientClear).not.toHaveBeenCalled();

		resolveNavigate();
		await waitFor(() =>
			expect(mocks.queryClientClear).toHaveBeenCalledTimes(1),
		);

		const navigateOrder = mocks.navigate.mock.invocationCallOrder[0];
		const queryClientClearOrder =
			mocks.queryClientClear.mock.invocationCallOrder[0];
		expect(navigateOrder).toBeLessThan(queryClientClearOrder);
	});

	test('passes redirect_cause=invalid_session through when requested (the LogoutRedirect path)', async () => {
		const { result } = renderHook(() => useLogout());

		act(() => {
			result.current.logout({ redirectCause: 'invalid_session' });
		});

		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));

		expect(mocks.navigate).toHaveBeenCalledWith({
			to: '/login',
			search: { rc: 'invalid_session' },
			replace: true,
			ignoreBlocker: true,
		});
		expect(mocks.postBroadcast).toHaveBeenCalledWith('publyapp:auth-sync', {
			type: 'logout',
		});
	});

	test('carries rto alongside rc when a return path is supplied (LogoutRedirect threading its current location)', async () => {
		const { result } = renderHook(() => useLogout());

		act(() => {
			result.current.logout({
				redirectCause: 'invalid_session',
				returnTo: '/staff/tenants/1?q=alice',
			});
		});

		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));

		expect(mocks.navigate).toHaveBeenCalledWith({
			to: '/login',
			search: { rc: 'invalid_session', rto: '/staff/tenants/1?q=alice' },
			replace: true,
			ignoreBlocker: true,
		});
	});

	test('navigates to an explicit redirectTo when supplied (accept-invitation "Not you?" flow)', async () => {
		const { result } = renderHook(() => useLogout());

		act(() => {
			result.current.logout({
				redirectTo: '/accept-invitation?id=abc&token=xyz',
			});
		});

		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));

		expect(mocks.navigate).toHaveBeenCalledWith({
			to: '/accept-invitation?id=abc&token=xyz',
			replace: true,
			ignoreBlocker: true,
		});
	});

	test('neutralizes an unsafe redirectTo instead of navigating off-origin (r3-users-auth F14)', async () => {
		const { result } = renderHook(() => useLogout());

		act(() => {
			result.current.logout({ redirectTo: '//evil.com' });
		});

		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));

		expect(mocks.navigate).toHaveBeenCalledWith({
			to: '/',
			replace: true,
			ignoreBlocker: true,
		});
	});

	test('broadcasts logout only after the server-side session clear settles, before navigating', async () => {
		let resolveClear: () => void = () => {};
		mocks.clear.mockReturnValue(
			new Promise<void>((resolve) => {
				resolveClear = resolve;
			}),
		);

		const { result } = renderHook(() => useLogout());

		act(() => {
			result.current.logout();
		});

		expect(mocks.postBroadcast).not.toHaveBeenCalled();
		expect(mocks.navigate).not.toHaveBeenCalled();

		resolveClear();
		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));

		expect(mocks.postBroadcast).toHaveBeenCalledTimes(1);
		const broadcastOrder = mocks.postBroadcast.mock.invocationCallOrder[0];
		const navigateOrder = mocks.navigate.mock.invocationCallOrder[0];
		expect(broadcastOrder).toBeLessThan(navigateOrder);
	});

	test('clears the persisted tenant selection once the server-side session clear settles (shared-browser regression)', async () => {
		let resolveClear: () => void = () => {};
		mocks.clear.mockReturnValue(
			new Promise<void>((resolve) => {
				resolveClear = resolve;
			}),
		);
		window.localStorage.setItem(SELECTED_TENANT_STORAGE_KEY, 't-1');
		window.sessionStorage.setItem('publyapp:visited-paths', '["/list"]');

		const { result } = renderHook(() => useLogout());

		act(() => {
			result.current.logout();
		});

		// The server clear has not settled yet: the selection must still be
		// intact, so a failed logout does not lose the user's workspace.
		expect(window.localStorage.getItem(SELECTED_TENANT_STORAGE_KEY)).toBe(
			't-1',
		);

		resolveClear();
		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));

		expect(window.localStorage.getItem(SELECTED_TENANT_STORAGE_KEY)).toBeNull();
		// The back arrow starts afresh after a sign-out.
		expect(window.sessionStorage.getItem('publyapp:visited-paths')).toBeNull();
	});

	test('ignores a second logout call while the first is still in flight', async () => {
		let resolveClear: () => void = () => {};
		mocks.clear.mockReturnValue(
			new Promise<void>((resolve) => {
				resolveClear = resolve;
			}),
		);

		const { result } = renderHook(() => useLogout());

		act(() => {
			result.current.logout();
		});
		expect(result.current.isLoggingOut).toBe(true);

		act(() => {
			result.current.logout();
		});

		await waitFor(() => expect(mocks.clear).toHaveBeenCalledTimes(1));

		resolveClear();
		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
		await waitFor(() =>
			expect(mocks.queryClientClear).toHaveBeenCalledTimes(1),
		);
	});

	test('dedupes concurrent logout calls from two independent hook instances (e.g. the QueryCache backstop and LogoutRedirect reacting to the same 401)', async () => {
		let resolveClear: () => void = () => {};
		mocks.clear.mockReturnValue(
			new Promise<void>((resolve) => {
				resolveClear = resolve;
			}),
		);

		const first = renderHook(() => useLogout());
		const second = renderHook(() => useLogout());

		act(() => {
			first.result.current.logout({ redirectCause: 'invalid_session' });
		});
		act(() => {
			second.result.current.logout({ redirectCause: 'invalid_session' });
		});

		await waitFor(() => expect(mocks.clear).toHaveBeenCalledTimes(1));

		resolveClear();
		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
		await waitFor(() =>
			expect(mocks.queryClientClear).toHaveBeenCalledTimes(1),
		);

		expect(mocks.postBroadcast).toHaveBeenCalledTimes(1);
		expect(mocks.navigate).toHaveBeenCalledWith({
			to: '/login',
			search: { rc: 'invalid_session' },
			replace: true,
			ignoreBlocker: true,
		});

		first.unmount();
		second.unmount();
	});

	test('allows a fresh logout after a prior deduped attempt settles (e.g. logging back in and out again)', async () => {
		const { result } = renderHook(() => useLogout());

		act(() => {
			result.current.logout();
		});
		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));

		vi.clearAllMocks();
		mocks.clear.mockResolvedValue(undefined);

		act(() => {
			result.current.logout();
		});
		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));

		expect(mocks.clear).toHaveBeenCalledTimes(1);
	});

	test('does not navigate when the server-side session clear fails, and allows retrying', async () => {
		mocks.clear.mockRejectedValueOnce(new Error('network error'));

		const { result } = renderHook(() => useLogout());

		act(() => {
			result.current.logout();
		});
		expect(result.current.isLoggingOut).toBe(true);

		await waitFor(() => expect(result.current.isLoggingOut).toBe(false));

		expect(mocks.navigate).not.toHaveBeenCalled();
		expect(mocks.postBroadcast).not.toHaveBeenCalled();

		mocks.clear.mockResolvedValueOnce(undefined);
		act(() => {
			result.current.logout();
		});

		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
	});

	describe('a refused session (invalid_session)', () => {
		const refused = () => {
			const { result } = renderHook(() => useLogout());
			act(() => {
				result.current.logout({ redirectCause: 'invalid_session' });
			});
			return result;
		};

		test('another person answers: the tab leaves for them and nobody is signed out', async () => {
			setShownPerson('first');
			mocks.whoAmI.mockResolvedValue({ id: 'second' });

			refused();

			await waitFor(() => expect(mocks.leave).toHaveBeenCalledTimes(1));
			expect(mocks.clear).not.toHaveBeenCalled();
			expect(mocks.postBroadcast).not.toHaveBeenCalled();
		});

		test('no person was known and the server answers: the tab leaves', async () => {
			mocks.whoAmI.mockResolvedValue({ id: 'second' });

			refused();

			await waitFor(() => expect(mocks.leave).toHaveBeenCalledTimes(1));
			expect(mocks.clear).not.toHaveBeenCalled();
		});

		test('nobody answers: the session is over, signed out as before', async () => {
			setShownPerson('first');

			refused();

			await waitFor(() => expect(mocks.clear).toHaveBeenCalledTimes(1));
			expect(mocks.leave).not.toHaveBeenCalled();
		});

		test('the same person answers (a repeated refusal): signed out as before, no leave', async () => {
			setShownPerson('first');
			mocks.whoAmI.mockResolvedValue({ id: 'first' });

			refused();

			await waitFor(() => expect(mocks.clear).toHaveBeenCalledTimes(1));
			expect(mocks.leave).not.toHaveBeenCalled();
		});

		test('just after a leave, when the page has no known person, it asks no more: signed out as before', async () => {
			window.sessionStorage.setItem(
				'publyapp:left-for-person-at',
				String(Date.now()),
			);
			mocks.whoAmI.mockResolvedValue({ id: 'second' });

			refused();

			await waitFor(() => expect(mocks.clear).toHaveBeenCalledTimes(1));
			expect(mocks.whoAmI).not.toHaveBeenCalled();
			expect(mocks.leave).not.toHaveBeenCalled();
		});

		test('just after a leave, a page with a known person still asks, and follows the next person', async () => {
			window.sessionStorage.setItem(
				'publyapp:left-for-person-at',
				String(Date.now()),
			);
			setShownPerson('first');
			mocks.whoAmI.mockResolvedValue({ id: 'second' });

			refused();

			await waitFor(() => expect(mocks.leave).toHaveBeenCalledTimes(1));
			expect(mocks.clear).not.toHaveBeenCalled();
		});

		test('the server does not answer in 5 s: signed out as before', async () => {
			vi.useFakeTimers();
			try {
				setShownPerson('first');
				mocks.whoAmI.mockReturnValue(new Promise(() => undefined));

				refused();
				await vi.advanceTimersByTimeAsync(5000);

				expect(mocks.clear).toHaveBeenCalledTimes(1);
				expect(mocks.leave).not.toHaveBeenCalled();
			} finally {
				vi.useRealTimers();
			}
		});

		test('the tab is already leaving: the refusal signs nobody out', async () => {
			mocks.leaving.current = true;
			mocks.whoAmI.mockResolvedValue({ id: 'second' });

			const result = refused();

			await waitFor(() => expect(result.current.isLoggingOut).toBe(false));
			expect(mocks.clear).not.toHaveBeenCalled();
			expect(mocks.whoAmI).not.toHaveBeenCalled();
			expect(mocks.leave).not.toHaveBeenCalled();
		});

		test('two refusals at once ask the server once', async () => {
			setShownPerson('first');
			mocks.whoAmI.mockResolvedValue({ id: 'second' });

			const first = renderHook(() => useLogout());
			const second = renderHook(() => useLogout());
			act(() => {
				first.result.current.logout({ redirectCause: 'invalid_session' });
				second.result.current.logout({ redirectCause: 'invalid_session' });
			});

			await waitFor(() => expect(mocks.leave).toHaveBeenCalledTimes(1));
			expect(mocks.whoAmI).toHaveBeenCalledTimes(1);
		});
	});

	test('a sign-out forgets the person shared by the tabs', async () => {
		window.localStorage.setItem('publyapp:signed-in-person', 'first');
		const { result } = renderHook(() => useLogout());

		act(() => {
			result.current.logout();
		});

		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
		expect(window.localStorage.getItem('publyapp:signed-in-person')).toBeNull();
	});
});
