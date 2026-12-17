import { IconMailForward, IconX } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataTableRowActions } from '~/components/table/row-actions';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import {
	DropdownMenuItem,
	DropdownMenuSeparator,
} from '~/components/ui/dropdown-menu';
import {
	TENANT_PERMISSION,
	type EffectivePermissions,
} from '~/lib/permissions/effective-permissions';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';
import { useTenantInvitationActionMutations } from '~/lib/query/tenant-members';

/** Who is acting; `hasFullAccess` is the `*` grant (an Owner). */
export type InvitationActor = Pick<
	EffectivePermissions,
	'can' | 'hasFullAccess'
>;

/** An invitation granting the Owner role is closed to anyone who is not an
 * Owner, like the Owner row of the roster. */
const isClosedToActor = (
	invitation: StaffTenantInvitationRow,
	actor: InvitationActor,
) => invitation.roles.some((role) => role.isFullAccess) && !actor.hasFullAccess;

/** True when the actor holds at least one of the two invitation permissions. */
export const canActOnInvitations = (can: InvitationActor['can']) =>
	can(TENANT_PERMISSION.invitationsResend) ||
	can(TENANT_PERMISSION.invitationsRevoke);

/** An entry that stays visible but disabled, with the reason written under it. */
const ClosedReason = ({ reason }: { reason: string }) => (
	<span className="block text-xs font-normal text-muted-foreground">
		{reason}
	</span>
);

/**
 * Row menu of the pending invitations: resend (at once) and cancel (after a
 * confirmation). Each entry needs its own permission; both are disabled with
 * their reason on an invitation granting the Owner role when the actor is not
 * an Owner.
 */
export const InvitationRowActions = ({
	tenantId,
	invitation,
	actor,
}: {
	tenantId: string;
	invitation: StaffTenantInvitationRow;
	actor: InvitationActor;
}) => {
	const { t } = useTranslation(['settings', 'common']);
	const [isCancelOpen, setIsCancelOpen] = useState(false);
	const { revoke, resend } = useTenantInvitationActionMutations();
	const canResend = actor.can(TENANT_PERMISSION.invitationsResend);
	const canCancel = actor.can(TENANT_PERMISSION.invitationsRevoke);
	if (!canResend && !canCancel) {
		return null;
	}

	const isClosed = isClosedToActor(invitation, actor);
	const reason = isClosed ? t('invitation-owner-action-reason') : null;
	const variables = { tenantId, invitationId: invitation.id };

	return (
		<>
			<DataTableRowActions
				ariaLabel={t('common:actions-for', { name: invitation.email })}
				testId={`tenant-invitation-actions-${invitation.id}`}
			>
				{canResend ? (
					<DropdownMenuItem
						disabled={isClosed || resend.isPending}
						data-testid="tenant-invitation-action-resend"
						onClick={() => resend.mutate(variables)}
					>
						<IconMailForward className="size-[15px]" />
						<span>
							{t('common:resend')}
							{reason === null ? null : <ClosedReason reason={reason} />}
						</span>
					</DropdownMenuItem>
				) : null}
				{canResend && canCancel ? <DropdownMenuSeparator /> : null}
				{canCancel ? (
					<DropdownMenuItem
						variant="destructive"
						disabled={isClosed}
						data-testid="tenant-invitation-action-cancel"
						onClick={() => setIsCancelOpen(true)}
					>
						<IconX className="size-[15px]" />
						<span>
							{t('invitation-cancel')}
							{reason === null ? null : <ClosedReason reason={reason} />}
						</span>
					</DropdownMenuItem>
				) : null}
			</DataTableRowActions>
			<ConfirmDialog
				isOpen={isCancelOpen}
				title={t('invitation-cancel-title', { email: invitation.email })}
				description={t('common:revoke-invitation-confirm-description')}
				confirmLabel={t('invitation-cancel')}
				cancelLabel={t('invitation-cancel-keep')}
				tone="danger"
				isPending={revoke.isPending}
				onConfirm={() =>
					// Refusals are toasted by the MutationCache; the dialog closes
					// either way so the row can be retried from the menu.
					revoke.mutate(variables, { onSettled: () => setIsCancelOpen(false) })
				}
				onOpenChange={setIsCancelOpen}
			/>
		</>
	);
};
