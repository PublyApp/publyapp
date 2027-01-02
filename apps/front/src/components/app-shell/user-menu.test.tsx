/** @vitest-environment jsdom */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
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
				theme: 'Theme',
				light: 'Light',
				dark: 'Dark',
				'log-out-in-progress': 'Logging out…',
				close: 'Fermer',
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
import { stubWindowWidth } from '~/test-helpers/stub-window-width';

import { AppShellUserMenu } from './user-menu';

// The menu draws its trigger once per surface (dropdown, then sheet); the first is the dropdown's.
const getTrigger = () =>
	screen.getAllByTestId('app-shell-user-menu-trigger')[0]!;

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
		vi.unstubAllGlobals();
	});

	test('opens the menu from the trigger and shows the current user name and email', async () => {
		render(<AppShellUserMenu />);

		expect(screen.queryByRole('menu')).toBeNull();
		// #2291 H6: the visible name is hidden below 640px and the avatar is
		// aria-hidden, so the trigger needs a width-independent accessible name.
		// WCAG 2.5.3: at desktop the visible name is part of that name.
		expect(getTrigger().getAttribute('aria-label')).toBe(
			'Account menu — Jane Doe',
		);
		fireEvent.click(getTrigger());

		const menu = await screen.findByRole('menu', { name: 'Account menu' });
		expect(menu).toBeTruthy();
		expect(screen.getAllByText('Jane Doe').length).toBeGreaterThan(0);
		// The sheet's subtitle repeats it, hidden from `md` by CSS.
		expect(screen.getAllByText('jane.doe@example.com').length).toBeGreaterThan(
			0,
		);
	});

	test('falls back to the un-named label when the user has no display name yet', async () => {
		mocks.currentUser = undefined;
		render(<AppShellUserMenu />);

		expect(screen.getAllByText('No name').length).toBeGreaterThan(0);
		expect(getTrigger().getAttribute('aria-label')).toBe('Account menu');
	});

	test('shows bones, not a made-up name, while the current user is pending', () => {
		mocks.currentUserState = 'pending';
		render(<AppShellUserMenu />);

		expect(getTrigger().textContent).toBe('');
		expect(getTrigger().getAttribute('aria-label')).toBe('Account menu');
	});

	test('keeps the un-named placeholder when the current user query fails', () => {
		mocks.currentUserState = 'error';
		render(<AppShellUserMenu />);

		expect(getTrigger().textContent).toContain('No name');
	});

	test('clicking Logout clears the query cache and server session, then navigates to /login without redirect_cause', async () => {
		render(<AppShellUserMenu />);

		fireEvent.click(getTrigger());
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

	test('offers Light and Dark in the menu, so the authed shell has a theme control on a phone (r3-shell-F6)', async () => {
		useUiStore.setState({ colorScheme: 'light' });
		render(<AppShellUserMenu />);

		fireEvent.click(getTrigger());
		const light = await screen.findByTestId('app-shell-user-menu-theme-light');
		const dark = await screen.findByTestId('app-shell-user-menu-theme-dark');
		expect(light.getAttribute('aria-checked')).toBe('true');
		expect(dark.getAttribute('aria-checked')).toBe('false');

		fireEvent.click(dark);

		expect(useUiStore.getState().colorScheme).toBe('dark');
	});

	test('lists the languages flat in the menu, the current one checked', async () => {
		render(<AppShellUserMenu />);

		fireEvent.click(getTrigger());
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

		fireEvent.click(getTrigger());
		fireEvent.click(
			await screen.findByTestId('app-shell-user-menu-language-fr'),
		);

		await waitFor(() => expect(mocks.invalidate).toHaveBeenCalledTimes(1));

		expect(mocks.setLocale).toHaveBeenCalledWith({ data: { locale: 'fr' } });
		expect(mocks.postBroadcast).toHaveBeenCalledWith('publyapp:locale-sync', {
			locale: 'fr',
		});
	});

	test('closes the whole user menu after a language choice', async () => {
		render(<AppShellUserMenu />);

		fireEvent.click(getTrigger());
		fireEvent.click(
			await screen.findByTestId('app-shell-user-menu-language-fr'),
		);

		await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
		expect(screen.queryByTestId('app-shell-user-menu-language-fr')).toBeNull();
	});

	test('selecting the current locale is a no-op', async () => {
		render(<AppShellUserMenu />);

		fireEvent.click(getTrigger());
		fireEvent.click(
			await screen.findByTestId('app-shell-user-menu-language-en'),
		);

		expect(mocks.setLocale).not.toHaveBeenCalled();
		expect(mocks.postBroadcast).not.toHaveBeenCalled();
	});

	test('on a phone the sheet heads with the name and email, lists the choices and has a translated close button', async () => {
		// The press reads the width of the window: a phone opens the sheet.
		stubWindowWidth(390);
		render(<AppShellUserMenu />);

		fireEvent.click(screen.getByTestId('app-shell-user-menu-trigger'));

		const sheet = await screen.findByRole('dialog');
		expect(
			within(sheet).getByRole('heading', { name: 'Jane Doe' }),
		).toBeTruthy();
		expect(within(sheet).getByText('jane.doe@example.com')).toBeTruthy();
		expect(
			within(sheet).getByTestId('app-shell-user-menu-language-fr'),
		).toBeTruthy();
		expect(
			within(sheet).getByTestId('app-shell-user-menu-theme-dark'),
		).toBeTruthy();
		expect(
			within(sheet).getByTestId('app-shell-user-menu-logout'),
		).toBeTruthy();
		expect(within(sheet).getByRole('button', { name: 'Fermer' })).toBeTruthy();
		expect(within(sheet).queryByRole('button', { name: 'Close' })).toBeNull();
	});
});
