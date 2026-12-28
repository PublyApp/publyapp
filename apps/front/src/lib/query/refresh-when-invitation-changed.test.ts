import { QueryClient } from '@tanstack/react-query';
import { describe, expect, test, vi } from 'vitest';

import { refreshWhenInvitationChanged } from './refresh-when-invitation-changed';

const mocks = vi.hoisted(() => ({
	invalidateStaff: vi.fn<() => Promise<void>>().mockResolvedValue(),
	invalidateTenant: vi.fn<() => Promise<void>>().mockResolvedValue(),
}));

vi.mock('./staff-invitations', () => ({
	invalidateStaffInvitations: mocks.invalidateStaff,
}));
vi.mock('./staff-tenant-invitations', () => ({
	invalidateStaffTenantInvitations: mocks.invalidateTenant,
}));

const queryClient = new QueryClient();

describe('refreshWhenInvitationChanged', () => {
	test.each([
		'invitation-token-already-accepted',
		'invitation-token-revoked',
		'invitation-token-expired',
		'invitation-already-accepted',
	])('%s makes the lists read the invitation again', async (translationKey) => {
		mocks.invalidateStaff.mockClear();
		mocks.invalidateTenant.mockClear();

		const refreshed = await refreshWhenInvitationChanged(
			{ status: 409, responseStatusCode: 409, translationKey, detail: 'x' },
			queryClient,
		);

		expect(refreshed).toBe(true);
		expect(mocks.invalidateStaff).toHaveBeenCalledOnce();
		expect(mocks.invalidateTenant).toHaveBeenCalledOnce();
	});

	test('any other refusal leaves the lists alone', async () => {
		mocks.invalidateStaff.mockClear();

		const refreshed = await refreshWhenInvitationChanged(
			{ status: 400, responseStatusCode: 400, translationKey: 'bad-request' },
			queryClient,
		);

		expect(refreshed).toBe(false);
		expect(mocks.invalidateStaff).not.toHaveBeenCalled();
	});
});
