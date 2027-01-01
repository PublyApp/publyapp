import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';
import { refreshWhenInvitationChanged } from '~/lib/query/refresh-when-invitation-changed';
import {
	invalidateStaffInvitations,
	useRevokeStaffInvitationMutation,
	useResendStaffInvitationMutation,
	useStaffInvitationLinkMutation,
} from '~/lib/query/staff-invitations';
import { copyToClipboard } from '~/utils/clipboard';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

/** What the invitation page does: copy the link, resend, revoke. */
export const useInvitationActions = ({
	invitationId,
	onRefresh,
	onAuthFailure,
}: {
	invitationId: string;
	onRefresh: () => Promise<void>;
	onAuthFailure: () => void;
}) => {
	const { t } = useTranslation(['staff-invitations', 'common']);
	const queryClient = useQueryClient();
	const [inviteLink, setInviteLink] = useState<string>('');
	const [pendingRevoke, setPendingRevoke] = useState(false);

	const copyLink = useStaffInvitationLinkMutation();
	const resend = useResendStaffInvitationMutation();
	const revoke = useRevokeStaffInvitationMutation();

	const activeMutationPending =
		copyLink.isPending || resend.isPending || revoke.isPending;

	// After a refusal, read the invitation and the lists again: it may have changed,
	// or the answers about what the viewer may do to it.
	// Never awaited by the callers: offline the reads wait for the network, and the
	// message and the closing of the window must not wait with them.
	const readAgain = async (error: unknown) => {
		if (!(await refreshWhenInvitationChanged(error, queryClient))) {
			await invalidateStaffInvitations(queryClient);
		}
		await onRefresh();
	};
	const refreshAfterRefusal = (error: unknown) => {
		// A link copied earlier is not trusted after any refusal.
		setInviteLink('');
		void readAgain(error);
	};

	const handleCopyLink = async () => {
		// No `throw` inside the try below: the React Compiler cannot lower
		// ThrowStatement-in-try/catch yet and would skip this component.
		let linkValidationError: string | null = null;
		try {
			const result = await copyLink.mutateAsync({ invitationId });
			const nextLink = result.link?.trim();
			if (!nextLink) {
				linkValidationError = t('invite-link-response-empty');
			} else {
				setInviteLink(nextLink);

				const copyResult = await copyToClipboard(nextLink);
				if (copyResult.ok) {
					toastLocalMutationResult.success(t('copy-link-success'));
					return;
				}

				if (copyResult.reason === 'unavailable') {
					toastLocalMutationResult.info(t('copy-link-ready'));
					return;
				}

				await displayLocalMutationFailure(
					copyResult.error,
					t('unable-to-copy-invite-link'),
				);
				return;
			}
		} catch (error) {
			if (shouldLogoutForFailure(error)) {
				onAuthFailure();
				return;
			}

			await displayLocalMutationFailure(error, t('unable-to-copy-invite-link'));
			refreshAfterRefusal(error);
		}
		if (linkValidationError !== null) {
			await displayLocalMutationFailure(
				new Error(linkValidationError),
				t('unable-to-copy-invite-link'),
			);
		}
	};

	const handleResend = async () => {
		try {
			await resend.mutateAsync({ invitationId });
		} catch (error) {
			if (shouldLogoutForFailure(error)) {
				onAuthFailure();
				return;
			}
			refreshAfterRefusal(error);
		}
	};

	const handleRevoke = async () => {
		try {
			await revoke.mutateAsync({ invitationId });
			await Promise.all([invalidateStaffInvitations(queryClient), onRefresh()]);
			setInviteLink('');
		} catch (error) {
			// Reset pending state on every exit path — no try/finally,
			// which the React Compiler cannot lower yet.
			if (shouldLogoutForFailure(error)) {
				onAuthFailure();
				setPendingRevoke(false);
				return;
			}
			setPendingRevoke(false);
			refreshAfterRefusal(error);
			return;
		}
		setPendingRevoke(false);
	};

	return {
		inviteLink,
		pendingRevoke,
		setPendingRevoke,
		revoke,
		activeMutationPending,
		handleCopyLink,
		handleResend,
		handleRevoke,
	};
};
