/** @vitest-environment jsdom */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.unmock('~/lib/hooks/use-logout');
import type { TestLabelMap } from '~/lib/testing/test-label-map';

const mocks = vi.hoisted(() => ({
	navigate:
		vi.fn<
			(options: {
				to: string;
				search?: unknown;
				replace?: boolean;
				ignoreBlocker?: boolean;
			}) => Promise<void>
		>(),
	invalidate: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
	clearSession: vi.fn<() => Promise<void>>(),
	setLocale:
		vi.fn<
			(opts: { data: { locale: string } }) => Promise<{ locale: string }>
		>(),
	postBroadcast: vi.fn<(channelName: string, data: unknown) => void>(),
	queryClientClear: vi.fn<() => void>(),
	resolvedLanguage: 'en' as string,
	currentUserState: 'success' as 'success' | 'pending' | 'error',
	currentUser: undefined as
		| {
				id: string;
				email: string;
				firstName: string | null;
				lastName: string | null;
				avatarUrl: string | null;
				displayName: string | null;
		  }
		| undefined,
}));

vi.mock('@tanstack/react-router', () => ({
	useNavigate: () => mocks.navigate,
	useRouter: () => ({ invalidate: mocks.invalidate }),
}));

vi.mock('@tanstack/react-query', () => ({
	useQueryClient: () => ({ clear: mocks.queryClientClear }),
}));

vi.mock('@tanstack/react-start', () => ({
	useServerFn: (fn: unknown) => fn,
}));

vi.mock('~/lib/server/session-actions', () => ({
	clearSession: mocks.clearSession,
}));

vi.mock('~/server/i18n-locale', () => ({
	setLocale: mocks.setLocale,
}));

vi.mock('~/lib/tab-sync/broadcast-sync', () => ({
	AUTH_SYNC_CHANNEL: 'publyapp:auth-sync',
	LOCALE_SYNC_CHANNEL: 'publyapp:locale-sync',
	THEME_SYNC_CHANNEL: 'publyapp:theme-sync',
	postBroadcast: mocks.postBroadcast,
}));

vi.mock('~/lib/query/auth', () => ({
	useCurrentUserQuery: () => ({
		data: mocks.currentUserState === 'success' ? mocks.currentUser : undefined,
		isPending: mocks.currentUserState === 'pending',
		isLoading: mocks.currentUserState === 'pending',
		isFetching: false,
		isError: mocks.currentUserState === 'error',
		error: mocks.currentUserState === 'error' ? new Error('boom') : null,
		refetch: () => Promise.resolve(),
	}),
	toCurrentUser: (raw: unknown) => raw,
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => {
			const labels: TestLabelMap = {
				'log-out': 'Log out',
				'account-menu': 'Account menu',
				'account-menu-with-name': 'Account menu — {{name}}',
				'un-named': 'No name',
				language: 'Language',
				'switch-to-light-mode': 'Switch to light mode',
				'switch-to-dark-mode': 'Switch to dark mode',
			};
			const label = labels[key] ?? key;
			if (typeof options?.name === 'string') {
				return label.replace('{{name}}', options.name);
			}
			return label;
		},
		i18n: { resolvedLanguage: mocks.resolvedLanguage },
	}),
}));

import { __resetLogoutInFlightForTests } from '~/lib/hooks/use-logout';
import { useUiStore } from '~/lib/store/ui-store';

import { AppShellUserMenu } from './user-menu';

describe('AppShellUserMenu', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		__resetLogoutInFlightForTests();
		mocks.clearSession.mockResolvedValue(undefined);
		mocks.navigate.mockResolvedValue(undefined);
		mocks.setLocale.mockResolvedValue({ locale: 'fr' });
		mocks.invalidate.mockResolvedValue(undefined);
		mocks.resolvedLanguage = 'en';
		mocks.currentUserState = 'success';
		mocks.currentUser = {
			id: 'user-1',
			email: 'jane.doe@example.com',
			firstName: 'Jane',
			lastName: 'Doe',
			avatarUrl: null,
			displayName: 'Jane Doe',
		};
	});

	afterEach(() => {
		cleanup();
	});

	test('opens the menu from the trigger and shows the current user name and email', async () => {
		render(<AppShellUserMenu />);

		expect(screen.queryByTestId('app-shell-user-menu')).toBeNull();
		// #2291 H6: the visible name is hidden below 640px and the avatar is
		// aria-hidden, so the trigger needs a width-independent accessible name.
		// WCAG 2.5.3: at desktop the visible name is part of that name.
		expect(
			screen
				.getByTestId('app-shell-user-menu-trigger')
				.getAttribute('aria-label'),
		).toBe('Account menu — Jane Doe');
		expect(
			screen.getByRole('button', { name: 'Account menu — Jane Doe' }),
		).toBeTruthy();
		fireEvent.click(screen.getByTestId('app-shell-user-menu-trigger'));

		const menu = await screen.findByTestId('app-shell-user-menu');
		expect(menu).toBeTruthy();
		expect(screen.getAllByText('Jane Doe').length).toBeGreaterThan(0);
		expect(screen.getByText('jane.doe@example.com')).toBeTruthy();
	});

	test('falls back to the un-named label when the user has no display name yet', async () => {
		mocks.currentUser = undefined;
		render(<AppShellUserMenu />);

		expect(screen.getAllByText('No name').length).toBeGreaterThan(0);
		expect(
			screen
				.getByTestId('app-shell-user-menu-trigger')
				.getAttribute('aria-label'),
		).toBe('Account menu');
	});

	test('shows bones, not a made-up name, while the current user is pending', () => {
		mocks.currentUserState = 'pending';
		render(<AppShellUserMenu />);

		const trigger = screen.getByTestId('app-shell-user-menu-trigger');
		expect(trigger.textContent).toBe('');
		expect(trigger.getAttribute('aria-label')).toBe('Account menu');
	});

	test('keeps the un-named placeholder when the current user query fails', () => {
		mocks.currentUserState = 'error';
		render(<AppShellUserMenu />);

		expect(
			screen.getByTestId('app-shell-user-menu-trigger').textContent,
		).toContain('No name');
	});

	test('clicking Logout clears the query cache and server session, then navigates to /login without redirect_cause', async () => {
		render(<AppShellUserMenu />);

		fireEvent.click(screen.getByTestId('app-shell-user-menu-trigger'));
		const logoutItem = await screen.findByTestId('app-shell-user-menu-logout');
		fireEvent.click(logoutItem);

		await waitFor(() => expect(mocks.navigate).toHaveBeenCalledTimes(1));
		// The cache clear fires only after navigation is initiated (see
		// 46424dcc) — wait for it separately instead of asserting it
		// synchronously alongside navigate.
		await waitFor(() =>
			expect(mocks.queryClientClear).toHaveBeenCalledTimes(1),
		);

		expect(mocks.clearSession).toHaveBeenCalledTimes(1);
		expect(mocks.navigate).toHaveBeenCalledWith({
			to: '/login',
			search: undefined,
			replace: true,
			ignoreBlocker: true,
		});

		const navigateOrder = mocks.navigate.mock.invocationCallOrder[0];
		const queryClientClearOrder =
			mocks.queryClientClear.mock.invocationCallOrder[0];
		expect(navigateOrder).toBeLessThan(queryClientClearOrder);
	});

	test('offers a theme toggle in the menu, so the authed shell has a theme control on a phone (r3-shell-F6)', async () => {
		useUiStore.setState({ colorScheme: 'light' });
		render(<AppShellUserMenu />);

		fireEvent.click(screen.getByTestId('app-shell-user-menu-trigger'));
		const themeItem = await screen.findByTestId('app-shell-user-menu-theme');
		expect(themeItem.textContent).toContain('Switch to dark mode');

		fireEvent.click(themeItem);

		expect(useUiStore.getState().colorScheme).toBe('dark');
	});

	test('opens the language submenu and shows the current locale checked', async () => {
		render(<AppShellUserMenu />);

		fireEvent.click(screen.getByTestId('app-shell-user-menu-trigger'));
		const languageTrigger = await screen.findByTestId(
			'app-shell-user-menu-language',
		);
		fireEvent.click(languageTrigger);

		const enOption = await screen.findByTestId(
			'app-shell-user-menu-language-en',
		);
		const frOption = await screen.findByTestId(
			'app-shell-user-menu-language-fr',
		);
		expect(enOption.getAttribute('aria-checked')).toBe('true');
		expect(frOption.getAttribute('aria-checked')).toBe('false');
	});

	test('selecting a different locale persists the cookie, broadcasts, then invalidates the router', async () => {
		render(<AppShellUserMenu />);

		fireEvent.click(screen.getByTestId('app-shell-user-menu-trigger'));
		const languageTrigger = await screen.findByTestId(
			'app-shell-user-menu-language',
		);
		fireEvent.click(languageTrigger);

		const frOption = await screen.findByTestId(
			'app-shell-user-menu-language-fr',
		);
		fireEvent.click(frOption);

		await waitFor(() => expect(mocks.invalidate).toHaveBeenCalledTimes(1));

		expect(mocks.setLocale).toHaveBeenCalledWith({ data: { locale: 'fr' } });
		expect(mocks.postBroadcast).toHaveBeenCalledWith('publyapp:locale-sync', {
			locale: 'fr',
		});
	});

	test('closes the whole user menu after a language choice', async () => {
		render(<AppShellUserMenu />);

		fireEvent.click(screen.getByTestId('app-shell-user-menu-trigger'));
		fireEvent.click(await screen.findByTestId('app-shell-user-menu-language'));
		fireEvent.click(
			await screen.findByTestId('app-shell-user-menu-language-fr'),
		);

		await waitFor(() =>
			expect(screen.queryByTestId('app-shell-user-menu')).toBeNull(),
		);
		expect(screen.queryByTestId('app-shell-user-menu-language-fr')).toBeNull();
	});

	test('selecting the current locale is a no-op', async () => {
		render(<AppShellUserMenu />);

		fireEvent.click(screen.getByTestId('app-shell-user-menu-trigger'));
		const languageTrigger = await screen.findByTestId(
			'app-shell-user-menu-language',
		);
		fireEvent.click(languageTrigger);

		const enOption = await screen.findByTestId(
			'app-shell-user-menu-language-en',
		);
		fireEvent.click(enOption);

		expect(mocks.setLocale).not.toHaveBeenCalled();
		expect(mocks.postBroadcast).not.toHaveBeenCalled();
	});
});
