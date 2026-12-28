import type { QueryClient } from '@tanstack/react-query';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

import { invalidateStaffInvitations } from './staff-invitations';
import { invalidateStaffTenantInvitations } from './staff-tenant-invitations';

// The causes that say the invitation is no longer pending.
const INVITATION_CHANGED_KEYS: ReadonlySet<string> = new Set([
	'invitation-token-already-accepted',
	'invitation-token-revoked',
	'invitation-token-expired',
	'invitation-already-accepted',
]);

/** A refused resend, link or revoke means the invitation changed while the page
 * was open: the lists read it again so they show what it is now. */
export const refreshWhenInvitationChanged = async (
	error: unknown,
	queryClient: QueryClient,
): Promise<boolean> => {
	const failure = toApiFailure(error);
	const key =
		failure.kind === 'problem' || failure.kind === 'validation'
			? failure.translationKey
			: undefined;
	if (key === undefined || !INVITATION_CHANGED_KEYS.has(key)) {
		return false;
	}
	await Promise.all([
		invalidateStaffInvitations(queryClient),
		invalidateStaffTenantInvitations(queryClient),
	]);
	return true;
};
