/**
 * @vitest-environment jsdom
 */
// A link copied earlier must not stay on the page once a refusal says the
// invitation is no longer pending.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	copy: vi.fn<() => Promise<{ link: string }>>(),
	resend: vi.fn<() => Promise<void>>(),
	failure: vi.fn<() => Promise<void>>(),
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('~/utils/clipboard', () => ({
	copyToClipboard: () => Promise.resolve({ ok: false, reason: 'unavailable' }),
}));
vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: mocks.failure,
	toastLocalMutationResult: {
		success: vi.fn<() => void>(),
		info: vi.fn<() => void>(),
	},
}));
vi.mock('~/lib/query/staff-invitations', () => ({
	invalidateStaffInvitations: vi.fn<() => Promise<void>>(),
	useStaffInvitationLinkMutation: () => ({
		mutateAsync: mocks.copy,
		isPending: false,
	}),
	useResendStaffInvitationMutation: () => ({
		mutateAsync: mocks.resend,
		isPending: false,
	}),
	useRevokeStaffInvitationMutation: () => ({
		mutateAsync: vi.fn<() => Promise<void>>(),
		isPending: false,
	}),
}));
vi.mock('~/lib/query/staff-tenant-invitations', () => ({
	invalidateStaffTenantInvitations: vi.fn<() => Promise<void>>(),
}));

import { useInvitationActions } from './_use-invitation-actions';

describe('useInvitationActions', () => {
	test('the copied link disappears when a resend says the invitation was revoked', async () => {
		mocks.copy.mockResolvedValue({ link: 'https://example.com/accept' });
		mocks.resend.mockRejectedValue({
			status: 409,
			responseStatusCode: 409,
			title: 'Conflict',
			translationKey: 'invitation-token-revoked',
		});
		const queryClient = new QueryClient();
		const wrapper = ({ children }: { children: ReactNode }) =>
			createElement(QueryClientProvider, { client: queryClient }, children);
		const { result } = renderHook(
			() =>
				useInvitationActions({
					invitationId: 'i-1',
					onRefresh: () => Promise.resolve(),
					onAuthFailure: () => undefined,
				}),
			{ wrapper },
		);

		await act(async () => {
			await result.current.handleCopyLink();
		});
		expect(result.current.inviteLink).toBe('https://example.com/accept');

		await act(async () => {
			await result.current.handleResend();
		});
		expect(result.current.inviteLink).toBe('');
	});

	test('offline, the message comes and the window closes without waiting for the re-read', async () => {
		mocks.copy.mockRejectedValue({
			status: 500,
			responseStatusCode: 500,
			title: 'Server error',
		});
		mocks.failure.mockResolvedValue(undefined);
		const queryClient = new QueryClient();
		const wrapper = ({ children }: { children: ReactNode }) =>
			createElement(QueryClientProvider, { client: queryClient }, children);
		// A read that never answers: the network is gone.
		const { result } = renderHook(
			() =>
				useInvitationActions({
					invitationId: 'i-1',
					onRefresh: () => new Promise<void>(() => undefined),
					onAuthFailure: () => undefined,
				}),
			{ wrapper },
		);

		await act(async () => {
			await result.current.handleCopyLink();
		});

		expect(mocks.failure).toHaveBeenCalledTimes(1);
	});
});
