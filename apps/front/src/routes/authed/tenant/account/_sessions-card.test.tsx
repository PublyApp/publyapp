/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

import type { OwnSessionResult } from '@org/client-ts/models/index';

const mocks = vi.hoisted(() => ({
	closeAsync: vi.fn<(input: Record<string, string>) => Promise<object>>(),
	closeOthersAsync: vi.fn<(input: Record<string, string>) => Promise<object>>(),
	refresh: vi.fn<() => Promise<void>>(),
	displayLocalMutationFailure:
		vi.fn<(error: unknown, fallback?: string) => Promise<void>>(),
	toastSuccess: vi.fn<(message: string) => void>(),
	toastInfo: vi.fn<(message: string) => void>(),
	query: {
		data: undefined as unknown,
		dataUpdatedAt: 0,
		isPending: false,
		isLoading: false,
		isFetching: false,
		isError: false,
		error: null as Error | null,
		refetch: vi.fn<() => Promise<void>>(),
	},
}));

type MutationOptions = { onSettled?: () => Promise<void> | void };

/** Like TanStack: pending until the call AND `onSettled` (the re-read) are done. */
const useFakeMutation = (
	run: (input: Record<string, string>) => Promise<object>,
	{ onSettled }: MutationOptions = {},
) => {
	const [isPending, setIsPending] = useState(false);
	const mutateAsync = async (input: Record<string, string>) => {
		setIsPending(true);
		const outcome = await run(input).then(
			(value) => ({ value }),
			(error: unknown) => ({ error }),
		);
		await onSettled?.();
		setIsPending(false);
		if ('error' in outcome) {
			throw outcome.error;
		}
		return outcome.value;
	};
	return { mutateAsync, isPending };
};

vi.mock('~/lib/query/tenant-account-sessions', async (importActual) => ({
	...(await importActual<
		typeof import('~/lib/query/tenant-account-sessions')
	>()),
	tenantAccountSessionsApi: {
		close: {
			useMutation: (options?: MutationOptions) =>
				useFakeMutation(mocks.closeAsync, options),
		},
		closeOthers: {
			useMutation: (options?: MutationOptions) =>
				useFakeMutation(mocks.closeOthersAsync, options),
		},
	},
	useOwnSessionsQuery: () => mocks.query,
	useRefreshOwnSessions: () => mocks.refresh,
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: mocks.displayLocalMutationFailure,
	toastLocalMutationResult: {
		success: mocks.toastSuccess,
		info: mocks.toastInfo,
	},
}));

const LABELS: TestLabelMap = {
	'active-sessions': 'Active sessions',
	'session-active-now': 'Active now',
	'this-session': 'This session',
	'sign-out-session': 'Sign out',
	'sign-out-session-named': 'Sign out {{device}}',
	'sign-out-other-sessions': 'Sign out all other sessions',
	'sign-out-session-title': 'Sign out this device?',
	'sign-out-session-description': '{{device}} will be signed out.',
	'sign-out-other-sessions-title': 'Sign out all other sessions?',
	'sign-out-other-sessions-description': 'Every other device.',
	'session-closed-success': 'Session signed out',
	'other-sessions-closed-success': 'Other sessions signed out',
	'session-already-closed': 'Already signed out.',
	'device-browser-on-os': '{{browser}} on {{os}}',
	'device-mobile-app': 'PublyApp mobile app',
	'device-unknown': 'Unknown device',
	'an-error-occurred': 'An error occurred',
	'own-sessions-impersonation-refused':
		'Sessions cannot be managed while impersonating',
	cancel: 'Cancel',
	close: 'Close',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, string>) =>
			(LABELS[key.replace(/^(common|account):/, '')] ?? key)
				.replace('{{device}}', options?.device ?? '')
				.replace('{{browser}}', options?.browser ?? '')
				.replace('{{os}}', options?.os ?? ''),
		i18n: {
			language: 'en',
			exists: (key: string) => key in LABELS,
			t: (key: string) => LABELS[key] ?? key,
		},
	}),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { SessionsCard } from './_sessions-card';

const NOW = new Date('2026-12-17T12:00:00Z');
const CHROME =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const SAFARI_IPHONE =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1';

const session = (
	id: string,
	overrides: Partial<OwnSessionResult>,
): OwnSessionResult => ({
	id,
	lastSeenAt: new Date(NOW.getTime() - 2 * 60 * 60 * 1000),
	userAgent: SAFARI_IPHONE,
	...overrides,
});

const CURRENT = session('s-current', {
	isCurrent: true,
	lastSeenAt: NOW,
	userAgent: CHROME,
});
const OTHER = session('s-other', { userAgent: SAFARI_IPHONE });

const withSessions = (...sessions: OwnSessionResult[]) => {
	mocks.query.data = sessions;
	mocks.query.dataUpdatedAt = NOW.getTime();
};

const problem = (status: number) =>
	Object.assign(new Error('problem'), { responseStatusCode: status });

const confirmDialog = () => screen.getByRole('alertdialog');

beforeEach(() => {
	mocks.refresh.mockResolvedValue(undefined);
});

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	mocks.query.data = undefined;
	mocks.query.isError = false;
	mocks.query.error = null;
});

describe('SessionsCard', () => {
	test('lists each session with its device, last activity and the right action, with the count in the header', () => {
		withSessions(CURRENT, OTHER);
		render(<SessionsCard tenantId="tenant-1" />);

		expect(screen.getByText('Active sessions · 2')).toBeTruthy();
		const rows = screen.getAllByTestId('tenant-account-session-row');
		expect(within(rows[0]!).getByText('Chrome on Windows')).toBeTruthy();
		expect(within(rows[0]!).getByText('Active now')).toBeTruthy();
		expect(within(rows[0]!).getByText('This session')).toBeTruthy();
		expect(within(rows[0]!).queryByRole('button')).toBeNull();
		expect(within(rows[1]!).getByText('Safari on iPhone')).toBeTruthy();
		expect(within(rows[1]!).getByText('2 hours ago')).toBeTruthy();
		expect(
			within(rows[1]!).getByRole('button', {
				name: 'Sign out Safari on iPhone',
			}),
		).toBeTruthy();
		expect(screen.queryByText(/approximate/i)).toBeNull();
	});

	test('an unknown user agent reads « Unknown device »', () => {
		withSessions(CURRENT, session('s-x', { userAgent: null }));
		render(<SessionsCard tenantId="tenant-1" />);

		expect(screen.getByText('Unknown device')).toBeTruthy();
	});

	test('hides « sign out all other sessions » when there is no other session', () => {
		withSessions(CURRENT);
		render(<SessionsCard tenantId="tenant-1" />);

		expect(
			screen.queryByRole('button', { name: 'Sign out all other sessions' }),
		).toBeNull();
	});

	test('closing one session asks first, then closes it, says so and re-reads the list', async () => {
		withSessions(CURRENT, OTHER);
		mocks.closeAsync.mockResolvedValue({});
		render(<SessionsCard tenantId="tenant-1" />);

		fireEvent.click(
			screen.getByRole('button', { name: 'Sign out Safari on iPhone' }),
		);
		expect(mocks.closeAsync).not.toHaveBeenCalled();
		expect(
			within(confirmDialog()).getByText('Safari on iPhone will be signed out.'),
		).toBeTruthy();
		fireEvent.click(
			within(confirmDialog()).getByRole('button', { name: 'Sign out' }),
		);

		await waitFor(() => {
			expect(mocks.closeAsync).toHaveBeenCalledWith({
				tenantId: 'tenant-1',
				sessionId: 's-other',
			});
		});
		await waitFor(() => {
			expect(mocks.toastSuccess).toHaveBeenCalledWith('Session signed out');
		});
		expect(mocks.refresh).toHaveBeenCalledTimes(1);
	});

	test('cancelling the confirmation closes nothing', () => {
		withSessions(CURRENT, OTHER);
		render(<SessionsCard tenantId="tenant-1" />);

		fireEvent.click(
			screen.getByRole('button', { name: 'Sign out all other sessions' }),
		);
		fireEvent.click(
			within(confirmDialog()).getByRole('button', { name: 'Cancel' }),
		);

		expect(mocks.closeOthersAsync).not.toHaveBeenCalled();
		expect(mocks.closeAsync).not.toHaveBeenCalled();
	});

	test('closing every other session asks first, then closes them', async () => {
		withSessions(CURRENT, OTHER);
		mocks.closeOthersAsync.mockResolvedValue({ closedCount: 1 });
		render(<SessionsCard tenantId="tenant-1" />);

		fireEvent.click(
			screen.getByRole('button', { name: 'Sign out all other sessions' }),
		);
		fireEvent.click(
			within(confirmDialog()).getByRole('button', {
				name: 'Sign out all other sessions',
			}),
		);

		await waitFor(() => {
			expect(mocks.closeOthersAsync).toHaveBeenCalledWith({
				tenantId: 'tenant-1',
			});
		});
		await waitFor(() => {
			expect(mocks.toastSuccess).toHaveBeenCalledWith(
				'Other sessions signed out',
			);
		});
		expect(mocks.refresh).toHaveBeenCalledTimes(1);
	});

	test('a session already closed elsewhere (404) re-reads the list with a plain message', async () => {
		withSessions(CURRENT, OTHER);
		mocks.closeAsync.mockRejectedValue(problem(404));
		render(<SessionsCard tenantId="tenant-1" />);

		fireEvent.click(
			screen.getByRole('button', { name: 'Sign out Safari on iPhone' }),
		);
		fireEvent.click(
			within(confirmDialog()).getByRole('button', { name: 'Sign out' }),
		);

		await waitFor(() => {
			expect(mocks.toastInfo).toHaveBeenCalledWith('Already signed out.');
		});
		expect(mocks.refresh).toHaveBeenCalledTimes(1);
		expect(mocks.displayLocalMutationFailure).not.toHaveBeenCalled();
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});

	test.each([409, 403])(
		'a %i refusal is shown with its real cause and the list is still re-read',
		async (status) => {
			withSessions(CURRENT, OTHER);
			const error = problem(status);
			mocks.closeAsync.mockRejectedValue(error);
			render(<SessionsCard tenantId="tenant-1" />);

			fireEvent.click(
				screen.getByRole('button', { name: 'Sign out Safari on iPhone' }),
			);
			fireEvent.click(
				within(confirmDialog()).getByRole('button', { name: 'Sign out' }),
			);

			await waitFor(() => {
				expect(mocks.displayLocalMutationFailure).toHaveBeenCalledWith(
					error,
					'An error occurred',
				);
			});
			expect(mocks.refresh).toHaveBeenCalledTimes(1);
			expect(mocks.toastSuccess).not.toHaveBeenCalled();
		},
	);

	test('keeps the confirm button busy until the list is re-read: no second request', async () => {
		withSessions(CURRENT, OTHER);
		mocks.closeAsync.mockResolvedValue({});
		let finishRefresh: () => void = () => undefined;
		mocks.refresh.mockReturnValue(
			new Promise<void>((resolve) => {
				finishRefresh = resolve;
			}),
		);
		render(<SessionsCard tenantId="tenant-1" />);

		fireEvent.click(
			screen.getByRole('button', { name: 'Sign out Safari on iPhone' }),
		);
		const confirmButton = () =>
			within(confirmDialog()).getByRole('button', { name: 'Sign out' });
		fireEvent.click(confirmButton());
		await waitFor(() => {
			expect(mocks.refresh).toHaveBeenCalledTimes(1);
		});

		// The call is done, the re-read is not: still busy, a click sends nothing.
		expect(confirmButton().getAttribute('aria-busy')).toBe('true');
		fireEvent.click(confirmButton());
		expect(mocks.closeAsync).toHaveBeenCalledTimes(1);

		finishRefresh();
		await waitFor(() => {
			expect(mocks.toastSuccess).toHaveBeenCalledWith('Session signed out');
		});
		expect(mocks.closeAsync).toHaveBeenCalledTimes(1);
	});

	test('a failed re-read shows no stale count and no « close all »', () => {
		withSessions(CURRENT, OTHER);
		mocks.query.isError = true;
		mocks.query.error = Object.assign(new Error('boom'), {
			responseStatusCode: 500,
		});
		render(<SessionsCard tenantId="tenant-1" />);

		expect(screen.getByText('Active sessions')).toBeTruthy();
		expect(screen.queryByText(/·/)).toBeNull();
		expect(
			screen.queryByRole('button', { name: 'Sign out all other sessions' }),
		).toBeNull();
	});

	test('a list refused under impersonation says the API cause', () => {
		mocks.query.isError = true;
		mocks.query.error = Object.assign(new Error('refused'), {
			responseStatusCode: 403,
			translationKey: 'own-sessions-impersonation-refused',
		});
		render(<SessionsCard tenantId="tenant-1" />);

		expect(
			screen.getByText('Sessions cannot be managed while impersonating'),
		).toBeTruthy();
	});

	test('shows no row while the list is loading', () => {
		mocks.query.isPending = true;
		mocks.query.isLoading = true;
		render(<SessionsCard tenantId="tenant-1" />);

		expect(screen.queryAllByTestId('tenant-account-session-row')).toHaveLength(
			0,
		);
		expect(screen.getByText('Active sessions')).toBeTruthy();
		mocks.query.isPending = false;
		mocks.query.isLoading = false;
	});
});
