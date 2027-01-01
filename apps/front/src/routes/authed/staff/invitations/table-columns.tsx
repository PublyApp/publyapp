import { IconSend, IconUser } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataTableRowActions } from '~/components/table/row-actions';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import { DropdownMenuItem } from '~/components/ui/dropdown-menu';
import { toastLocalMutationResult } from '~/lib/mutation-feedback/mutation-toast';
import {
	STAFF_INVITATION_PERMISSION,
	type StaffRights,
} from '~/lib/permissions/use-staff-rights';
import {
	invalidateStaffInvitations,
	useResendStaffInvitationMutation,
	useRevokeStaffInvitationMutation,
} from '~/lib/query/staff-invitations';

import type { StaffInvitationRow } from './list-helpers';

const InvitationRowMenu = ({
	row,
	rights,
}: {
	row: StaffInvitationRow;
	rights: StaffRights;
}) => {
	const { t } = useTranslation(['staff-invitations', 'common']);
	const queryClient = useQueryClient();
	const [isConfirmOpen, setConfirmOpen] = useState(false);
	const resendMutation = useResendStaffInvitationMutation();
	const revokeMutation = useRevokeStaffInvitationMutation();
	const isActionPending = resendMutation.isPending || revokeMutation.isPending;
	const canManage = row.status === 'pending';
	const maySend = maySendTo(row, rights);
	const mayRevoke = mayRevokeFor(row, rights);

	const handleIneligibleAction = () => {
		toastLocalMutationResult.warning(
			t('only-pending-invitations-can-be-managed'),
		);
	};

	const handleResend = async () => {
		if (!canManage) {
			handleIneligibleAction();
			return;
		}

		try {
			await resendMutation.mutateAsync({ invitationId: row.id });
			await invalidateStaffInvitations(queryClient);
		} catch {
			// MutationCache owns the feedback; read the list again (not awaited: offline it would
			// keep the window open), the viewer's rights may have changed.
			void invalidateStaffInvitations(queryClient);
		}
	};

	const handleRevoke = async () => {
		if (!canManage) {
			handleIneligibleAction();
			setConfirmOpen(false);
			return;
		}

		try {
			await revokeMutation.mutateAsync({ invitationId: row.id });
			await invalidateStaffInvitations(queryClient);
		} catch {
			// MutationCache owns the feedback; read the list again (not awaited: offline it would
			// keep the window open), the viewer's rights may have changed.
			void invalidateStaffInvitations(queryClient);
		}
		// No try/finally: the React Compiler cannot lower finally clauses
		// yet and would skip this component.
		setConfirmOpen(false);
	};

	return (
		<>
			<DataTableRowActions
				ariaLabel={t('common:actions-for', {
					name: row.email || t('common:invitation'),
				})}
				testId={`staff-invitation-actions-${row.id}`}
			>
				{maySend ? (
					<DropdownMenuItem
						onClick={() => void handleResend()}
						disabled={isActionPending}
					>
						<IconSend className="size-[15px]" />
						{t('send-reminder')}
					</DropdownMenuItem>
				) : null}
				{mayRevoke ? (
					<DropdownMenuItem
						onClick={() =>
							void (canManage ? setConfirmOpen(true) : handleRevoke())
						}
						disabled={isActionPending}
					>
						<IconUser className="size-[15px]" />
						{t('common:revoke-invitation')}
					</DropdownMenuItem>
				) : null}
			</DataTableRowActions>
			<ConfirmDialog
				isOpen={isConfirmOpen}
				title={t('common:revoke-invitation')}
				description={t('invitation-removal-description')}
				confirmLabel={t('common:revoke')}
				isPending={revokeMutation.isPending}
				onConfirm={() => void handleRevoke()}
				onOpenChange={setConfirmOpen}
			/>
		</>
	);
};

const maySendTo = (row: StaffInvitationRow, rights: StaffRights): boolean =>
	rights.can(STAFF_INVITATION_PERMISSION.resend, { canBeChanged: row.canSend });

const mayRevokeFor = (row: StaffInvitationRow, rights: StaffRights): boolean =>
	rights.can(STAFF_INVITATION_PERMISSION.revoke, {
		canBeChanged: row.canRevoke,
	});

/** Nothing left to offer: no menu at all. */
export const InvitationRowActions = (props: {
	row: StaffInvitationRow;
	rights: StaffRights;
}) =>
	maySendTo(props.row, props.rights) ||
	mayRevokeFor(props.row, props.rights) ? (
		<InvitationRowMenu {...props} />
	) : null;
