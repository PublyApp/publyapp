/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { createInstance } from 'i18next';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { routeComponent } from '~/__tests__/support/render-route';
import resourceFR from '~/i18n/locales/fr';
import { registerBrowserI18n } from '~/lib/i18n/browser-i18n';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

const mocks = vi.hoisted(() => ({
	mutateAsync: vi.fn<(input: Record<string, unknown>) => Promise<object>>(),
	reset: vi.fn<() => void>(),
	displayLocalMutationFailure:
		vi.fn<(error: unknown, fallback?: string) => void>(),
	toastSuccess: vi.fn<(message: string) => void>(),
	refreshSessions: vi.fn<() => Promise<void>>(),
}));

// The leave guard: the options it was armed with and the state the test wants.
const guard = vi.hoisted(() => ({
	shouldBlockFn: undefined as undefined | (() => boolean),
	status: 'idle',
	reset: vi.fn<() => void>(),
}));

vi.mock('@tanstack/react-router', () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
	}),
	useBlocker: (options: { shouldBlockFn: () => boolean }) => {
		guard.shouldBlockFn = options.shouldBlockFn;
		return { status: guard.status, proceed: undefined, reset: guard.reset };
	},
}));

vi.mock('~/lib/query/tenants-for-picker', () => ({
	useResolvedWorkspaceTenantId: () => 'tenant-1',
}));

vi.mock('~/lib/query/tenant-account-security', () => ({
	tenantAccountSecurityApi: {
		changePassword: {
			useMutation: () => ({
				mutateAsync: mocks.mutateAsync,
				reset: mocks.reset,
				isPending: false,
			}),
		},
	},
}));

vi.mock('~/lib/query/tenant-account-sessions', () => ({
	useRefreshOwnSessions: () => mocks.refreshSessions,
}));

// The sessions card has its own tests (`_sessions-card.test.tsx`).
vi.mock('./_sessions-card', () => ({
	SessionsCard: () => <div data-testid="sessions-card-stub" />,
}));

vi.mock('~/lib/query/auth', () => ({
	useCurrentUserQuery: () => ({ data: { id: 'u1', email: 'me@example.test' } }),
	toCurrentUser: (data: { id: string; email: string }) => data,
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: mocks.displayLocalMutationFailure,
	toastLocalMutationResult: { success: mocks.toastSuccess },
}));

const EN_LABELS: TestLabelMap = {
	security: 'Security',
	'change-password': 'Change password',
	'current-password': 'Current password',
	'new-password': 'New password',
	'confirm-new-password': 'Confirm new password',
	'current-password-required': 'Enter your current password',
	'password-too-short': 'Your new password is too short',
	'confirm-password-required': 'Confirm your new password',
	'passwords-do-not-match': 'Passwords do not match',
	'password-min-length-hint': '{{characters}} characters minimum',
	'password-change-notice': 'Your other devices will be signed out.',
	'password-changed-success': 'Password changed',
	'security-page-description': 'Manage your password and devices.',
	'an-error-occurred': 'An error occurred',
	'show-password': 'Show password',
	'hide-password': 'Hide password',
};

const stripNs = (key: string) => key.replace(/^(common|account):/, '');

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) =>
			(EN_LABELS[stripNs(key)] ?? key).replace(
				'{{characters}}',
				String(options?.characters),
			),
		i18n: {
			resolvedLanguage: 'en',
			language: 'en',
			exists: (key: string) => key in EN_LABELS,
			t: (key: string) => EN_LABELS[key] ?? key,
		},
	}),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { Route } from './security';

const AccountSecurityPage = routeComponent(Route);

// The refusals are worded by the shared wrapper from the browser's language.
const useFrench = () => {
	const french = createInstance();
	void french.init({
		lng: 'fr',
		defaultNS: 'common',
		ns: ['common', 'response-message', 'validation'],
		resources: {
			fr: {
				common: resourceFR.common,
				'response-message': resourceFR['response-message'],
				validation: resourceFR.validation,
			},
		},
		interpolation: { escapeValue: false },
		initAsync: false,
	});
	registerBrowserI18n(french);
};
const frenchResponseMessage = (
	key: string,
	namespace: 'response-message' | 'validation' = 'response-message',
): string => {
	const bundle: Record<string, string> = resourceFR[namespace];
	return bundle[key] ?? key;
};

const A_PASSWORD = 'old-password-1';
const A_NEW_PASSWORD = 'a-brand-new-password';

const type = (label: string, value: string) => {
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
};

const fill = (current: string, next: string, confirm: string) => {
	type('Current password', current);
	type('New password', next);
	type('Confirm new password', confirm);
};

const submit = () => {
	fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
};

afterEach(() => {
	registerBrowserI18n(undefined);
	cleanup();
	vi.clearAllMocks();
});

describe('AccountSecurityPage', () => {
	test('security asks before the page is left only while the form holds unsaved text', () => {
		render(<AccountSecurityPage />);
		expect(guard.shouldBlockFn?.()).toBe(false);

		type('Current password', A_PASSWORD);
		expect(guard.shouldBlockFn?.()).toBe(true);
	});

	test('the leave question shows when the page is blocked, and Stay resets it', () => {
		guard.status = 'blocked';
		render(<AccountSecurityPage />);

		guard.status = 'idle';
		fireEvent.click(screen.getByRole('button', { name: 'stay' }));
		expect(guard.reset).toHaveBeenCalled();
	});

	test('renders the password form, the subtitle and the sessions card, with no read-only or 2FA control', () => {
		render(<AccountSecurityPage />);

		expect(screen.getByRole('heading', { name: 'Security' })).toBeTruthy();
		expect(screen.getByTestId('tenant-account-password-form')).toBeTruthy();
		expect(
			screen.getByText('Your other devices will be signed out.'),
		).toBeTruthy();
		expect(screen.queryByText(/two-factor/i)).toBeNull();
		expect(screen.getByText('Manage your password and devices.')).toBeTruthy();
		expect(screen.getByTestId('sessions-card-stub')).toBeTruthy();
		expect(screen.queryByTestId('account-read-only-badge')).toBeNull();
	});

	test('sets the autocomplete hints password managers rely on', () => {
		render(<AccountSecurityPage />);

		expect(
			screen.getByLabelText('Current password').getAttribute('autocomplete'),
		).toBe('current-password');
		expect(
			screen.getByLabelText('New password').getAttribute('autocomplete'),
		).toBe('new-password');
		expect(
			screen
				.getByLabelText('Confirm new password')
				.getAttribute('autocomplete'),
		).toBe('new-password');
	});

	test('carries the account e-mail as a hidden username for password managers', () => {
		const { container } = render(<AccountSecurityPage />);
		const username = container.querySelector<HTMLInputElement>(
			'input[autocomplete="username"]',
		);

		expect(username?.value).toBe('me@example.test');
		expect(username?.getAttribute('aria-hidden')).toBe('true');
	});

	test('the notice is a status, and describedby only names rendered ids', () => {
		render(<AccountSecurityPage />);

		expect(
			screen
				.getByText('Your other devices will be signed out.')
				.closest('[role]')
				?.getAttribute('role'),
		).toBe('status');
		expect(
			screen
				.getByLabelText('Current password')
				.getAttribute('aria-describedby'),
		).toBeNull();
		expect(
			screen.getByLabelText('New password').getAttribute('aria-describedby'),
		).toBe('account-new-password-hint');
	});

	test('the length hint turns met once the new password is long enough', () => {
		render(<AccountSecurityPage />);
		const hint = screen.getByTestId('password-min-length-hint');

		expect(hint.textContent).toBe('12 characters minimum');
		expect(hint.getAttribute('data-met')).toBe('false');
		type('New password', A_NEW_PASSWORD);
		expect(hint.getAttribute('data-met')).toBe('true');
	});

	test('sends the passwords, toasts, resets the form and drops the variables', async () => {
		mocks.mutateAsync.mockResolvedValue({});
		render(<AccountSecurityPage />);

		fill(A_PASSWORD, A_NEW_PASSWORD, A_NEW_PASSWORD);
		submit();

		await waitFor(() => {
			expect(mocks.toastSuccess).toHaveBeenCalledWith('Password changed');
		});
		expect(mocks.mutateAsync).toHaveBeenCalledWith({
			tenantId: 'tenant-1',
			currentPassword: A_PASSWORD,
			newPassword: A_NEW_PASSWORD,
		});
		expect(mocks.reset).toHaveBeenCalledTimes(1);
		// The API closed the other sessions: the list on this page is re-read.
		expect(mocks.refreshSessions).toHaveBeenCalledTimes(1);
		for (const label of [
			'Current password',
			'New password',
			'Confirm new password',
		]) {
			expect((screen.getByLabelText(label) as HTMLInputElement).value).toBe('');
		}
		// Right after the change nothing is unsaved: leaving asks nothing.
		await waitFor(() => expect(guard.shouldBlockFn?.()).toBe(false));
	});

	test('a short new password and a mismatch never reach the API', async () => {
		render(<AccountSecurityPage />);

		fill(A_PASSWORD, 'short', 'different');
		submit();

		expect(
			await screen.findByText('Your new password is too short'),
		).toBeTruthy();
		expect(screen.getByText('Passwords do not match')).toBeTruthy();
		expect(mocks.mutateAsync).not.toHaveBeenCalled();
		expect(mocks.refreshSessions).not.toHaveBeenCalled();
	});

	test('a missing current password is refused locally', async () => {
		render(<AccountSecurityPage />);

		fill('', A_NEW_PASSWORD, A_NEW_PASSWORD);
		submit();

		expect(await screen.findByText('Enter your current password')).toBeTruthy();
		expect(mocks.mutateAsync).not.toHaveBeenCalled();
	});

	test('a wrong current password is shown on that field, in French, and keeps the form', async () => {
		useFrench();
		mocks.mutateAsync.mockRejectedValue({
			status: 422,
			translationKey: 'current-password-incorrect',
			errors: { CurrentPassword: ['The current password is incorrect'] },
		});
		render(<AccountSecurityPage />);

		fill(A_PASSWORD, A_NEW_PASSWORD, A_NEW_PASSWORD);
		submit();

		expect(
			await screen.findByText(
				frenchResponseMessage('current-password-incorrect'),
			),
		).toBeTruthy();
		expect(mocks.displayLocalMutationFailure).not.toHaveBeenCalled();
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
		expect(
			(screen.getByLabelText('New password') as HTMLInputElement).value,
		).toBe(A_NEW_PASSWORD);
		await waitFor(() => {
			expect(document.activeElement).toBe(
				screen.getByLabelText('Current password'),
			);
		});
	});

	test('a refusal with an unknown key is shown on its field as the generic sentence, never the API English', async () => {
		useFrench();
		mocks.mutateAsync.mockRejectedValue({
			status: 422,
			translationKey: 'unknown-key',
			errors: { NewPassword: ['The new password must be different'] },
		});
		render(<AccountSecurityPage />);

		fill(A_NEW_PASSWORD, A_NEW_PASSWORD, A_NEW_PASSWORD);
		submit();

		expect(
			await screen.findByText(frenchResponseMessage('invalid', 'validation')),
		).toBeTruthy();
		expect(screen.queryByText('The new password must be different')).toBeNull();
		expect(mocks.displayLocalMutationFailure).not.toHaveBeenCalled();
	});

	test.each([
		['rate limit', 429],
		['impersonation', 403],
		['server error', 500],
	])(
		'a %s refusal (%i) goes to a toast with the API cause',
		async (_name, status) => {
			const error = { status, detail: 'cause from the API' };
			mocks.mutateAsync.mockRejectedValue(error);
			render(<AccountSecurityPage />);

			fill(A_PASSWORD, A_NEW_PASSWORD, A_NEW_PASSWORD);
			submit();

			await waitFor(() => {
				expect(mocks.displayLocalMutationFailure).toHaveBeenCalledWith(
					error,
					'An error occurred',
				);
			});
			expect(mocks.toastSuccess).not.toHaveBeenCalled();
		},
	);
});
