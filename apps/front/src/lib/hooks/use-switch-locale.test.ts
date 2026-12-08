/** @vitest-environment jsdom */
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	invalidate: vi.fn<() => Promise<void>>(),
	setLocale:
		vi.fn<
			(args: { data: { locale: string } }) => Promise<{ locale: string }>
		>(),
	postBroadcast: vi.fn<(channelName: string, data: unknown) => void>(),
}));

vi.mock('@tanstack/react-router', () => ({
	useRouter: () => ({ invalidate: mocks.invalidate }),
}));

vi.mock('@tanstack/react-start', () => ({
	useServerFn: (fn: unknown) => fn,
}));

vi.mock('~/server/i18n-locale', () => ({
	setLocale: mocks.setLocale,
}));

vi.mock('~/lib/tab-sync/broadcast-sync', () => ({
	LOCALE_SYNC_CHANNEL: 'publyapp:locale-sync',
	postBroadcast: mocks.postBroadcast,
}));

vi.mock('@org/shared-ts/lib/logger', () => ({
	logger: { error: vi.fn<(message: string, ...args: unknown[]) => void>() },
	toLogError: (error: unknown) =>
		error instanceof Error ? error : new Error(String(error)),
}));

import { useSwitchLocale } from './use-switch-locale';

describe('useSwitchLocale', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.setLocale.mockResolvedValue({ locale: 'fr' });
		mocks.invalidate.mockResolvedValue(undefined);
	});

	afterEach(() => {
		vi.clearAllMocks();
	});

	test('persists the cookie, broadcasts, and invalidates the router', async () => {
		const { result } = renderHook(() => useSwitchLocale());

		act(() => {
			result.current.switchLocale('fr');
		});

		await waitFor(() => expect(mocks.invalidate).toHaveBeenCalledTimes(1));

		expect(mocks.setLocale).toHaveBeenCalledWith({ data: { locale: 'fr' } });
		expect(mocks.postBroadcast).toHaveBeenCalledWith('publyapp:locale-sync', {
			locale: 'fr',
		});
	});

	test('ignores a second switch call while the first is still in flight', async () => {
		let resolveSetLocale: () => void = () => {};
		mocks.setLocale.mockReturnValue(
			new Promise((resolve) => {
				resolveSetLocale = () => resolve({ locale: 'fr' });
			}),
		);

		const { result } = renderHook(() => useSwitchLocale());

		act(() => {
			result.current.switchLocale('fr');
		});
		expect(result.current.isSwitching).toBe(true);

		act(() => {
			result.current.switchLocale('en');
		});

		expect(mocks.setLocale).toHaveBeenCalledTimes(1);
		expect(mocks.setLocale).toHaveBeenCalledWith({ data: { locale: 'fr' } });

		resolveSetLocale();
		await waitFor(() => expect(mocks.invalidate).toHaveBeenCalledTimes(1));
	});

	test('surfaces a failed switch instead of failing silently', async () => {
		mocks.setLocale.mockRejectedValueOnce(new Error('network error'));

		const { result } = renderHook(() => useSwitchLocale());

		act(() => {
			result.current.switchLocale('fr');
		});

		await waitFor(() => expect(result.current.isSwitching).toBe(false));

		expect(result.current.hasFailed).toBe(true);
		expect(mocks.postBroadcast).not.toHaveBeenCalled();
	});
});
