/**
 * @vitest-environment jsdom
 */
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { ConfirmDialogProps } from '~/components/ui/confirm-dialog';

import type { OwnSessionResult } from '@org/client-ts/models/index';

const mocks = vi.hoisted(() => ({
	closeAsync: vi.fn<(input: Record<string, string>) => Promise<object>>(),
	refresh: vi.fn<() => Promise<void>>(),
	// The props the dialog was last rendered with: what a click during its
	// exit animation would call.
	dialog: { current: undefined as ConfirmDialogProps | undefined },
}));

vi.mock('~/components/ui/confirm-dialog', () => ({
	ConfirmDialog: (props: ConfirmDialogProps) => {
		mocks.dialog.current = props;
		return null;
	},
}));

vi.mock('~/lib/query/tenant-account-sessions', async (importActual) => ({
	...(await importActual<
		typeof import('~/lib/query/tenant-account-sessions')
	>()),
	tenantAccountSessionsApi: {
		close: {
			useMutation: () => ({
				mutateAsync: mocks.closeAsync,
				isPending: false,
			}),
		},
		closeOthers: {
			useMutation: () => ({
				mutateAsync: vi.fn<() => Promise<object>>(),
				isPending: false,
			}),
		},
	},
	useOwnSessionsQuery: () => ({
		data: [
			{ id: 's-current', isCurrent: true },
			{ id: 's-other', isCurrent: false, userAgent: 'curl/8' },
		] satisfies OwnSessionResult[],
		dataUpdatedAt: 0,
		isPending: false,
		isLoading: false,
		isFetching: false,
		isError: false,
		error: null,
		refetch: vi.fn<() => Promise<void>>(),
	}),
	useRefreshOwnSessions: () => mocks.refresh,
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: vi.fn<(error: unknown) => void>(),
	toastLocalMutationResult: {
		success: vi.fn<(message: string) => void>(),
		info: vi.fn<(message: string) => void>(),
	},
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => key.replace(/^(common|account):/, ''),
		i18n: { language: 'en', exists: () => false, t: (key: string) => key },
	}),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { SessionsCard } from './_sessions-card';

const latest = (): ConfirmDialogProps => {
	if (!mocks.dialog.current) {
		throw new Error('the dialog was never rendered');
	}
	return mocks.dialog.current;
};

const openForOtherSession = () => {
	render(<SessionsCard tenantId="tenant-1" />);
	fireEvent.click(
		screen.getByRole('button', { name: /sign-out-session-named/ }),
	);
	expect(latest().isOpen).toBe(true);
};

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	mocks.dialog.current = undefined;
});

describe('SessionsCard: a click that lands while the dialog fades out', () => {
	test('after Cancel it closes nothing: the member decided to keep the session', () => {
		openForOtherSession();

		act(() => latest().onOpenChange(false));
		expect(latest().isOpen).toBe(false);
		act(() => latest().onConfirm());

		expect(mocks.closeAsync).not.toHaveBeenCalled();
	});

	test('after a success it sends no second request', async () => {
		mocks.closeAsync.mockResolvedValue({});
		openForOtherSession();

		await act(async () => latest().onConfirm());
		expect(mocks.closeAsync).toHaveBeenCalledTimes(1);
		expect(latest().isOpen).toBe(false);
		await act(async () => latest().onConfirm());

		expect(mocks.closeAsync).toHaveBeenCalledTimes(1);
	});
});
