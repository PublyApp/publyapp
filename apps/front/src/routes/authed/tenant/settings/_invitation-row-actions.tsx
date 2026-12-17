import { IconMailForward, IconX, type TablerIcon } from '@tabler/icons-react';
import { Fragment, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataTableRowActions } from '~/components/table/row-actions';
import { Button } from '~/components/ui/button';
import { ClosedActionButton } from '~/components/ui/closed-action-button';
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

import { invitationDisplayStatus } from './_invitation-expiry';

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

/** One entry of the row: data, so the buttons (desktop) and the menu (phone) read the same list. */
type InvitationEntry = {
	key: 'resend' | 'cancel';
	icon: TablerIcon;
	/** The short visible label of the desktop button. */
	label: string;
	/** The full label of the phone menu entry. */
	menuLabel: string;
	/** The accessible name: the action and who it is for. */
	ariaLabel: string;
	/** Why the entry is closed to this actor, else null. */
	reason: string | null;
	isPending: boolean;
	onSelect: () => void;
};

/** The row buttons are the compact 28 px size of the design. */
const BUTTON_CLASS = 'h-7 px-2.5 text-xs';
/** The cancel button: outline, red text and border (the design's breached tone). */
const CANCEL_CLASS =
	'border-(--radan-ui-status-breached-border) text-(--radan-ui-status-breached-foreground) hover:bg-(--radan-ui-status-breached-background)';
const buttonClass = (key: string) =>
	key === 'cancel' ? `${BUTTON_CLASS} ${CANCEL_CLASS}` : BUTTON_CLASS;

/** Desktop: the two visible buttons of the design. A closed one keeps its
 * tooltip, and the reason is also written under the buttons: a touch screen
 * (a tablet) opens no tooltip. */
const InvitationButtons = ({ entries }: { entries: InvitationEntry[] }) => {
	const reason = entries.find((entry) => entry.reason !== null)?.reason;

	return (
		<div className="flex flex-col items-end gap-1 px-3 max-md:hidden">
			<div className="flex items-center gap-2">
				{entries.map((entry) => (
					<InvitationButton key={entry.key} entry={entry} />
				))}
			</div>
			{reason ? (
				<p className="text-right text-xs text-muted-foreground">{reason}</p>
			) : null}
		</div>
	);
};

const InvitationButton = ({ entry }: { entry: InvitationEntry }) => {
	const content = (
		<>
			{entry.key === 'cancel' ? null : <entry.icon className="size-[14px]" />}
			{entry.label}
		</>
	);
	const common = {
		variant: 'outline',
		size: 'sm',
		className: buttonClass(entry.key),
		'aria-label': entry.ariaLabel,
		'data-testid': `tenant-invitation-action-${entry.key}`,
	} as const;
	if (entry.reason !== null) {
		return (
			<ClosedActionButton {...common} reason={entry.reason}>
				{content}
			</ClosedActionButton>
		);
	}

	return (
		<Button
			type="button"
			{...common}
			loading={entry.isPending}
			onClick={entry.onSelect}
		>
			{content}
		</Button>
	);
};

/** Phone: the same entries in the compact row menu; a closed one shows its reason under it. */
const InvitationMenu = ({
	entries,
	email,
	id,
}: {
	entries: InvitationEntry[];
	email: string;
	id: string;
}) => {
	const { t } = useTranslation('common');

	return (
		<div className="md:hidden">
			<DataTableRowActions
				ariaLabel={t('actions-for', { name: email })}
				testId={`tenant-invitation-actions-${id}`}
			>
				{entries.map((entry, index) => (
					<Fragment key={entry.key}>
						{index > 0 ? <DropdownMenuSeparator /> : null}
						<DropdownMenuItem
							variant={entry.key === 'cancel' ? 'destructive' : undefined}
							disabled={entry.reason !== null || entry.isPending}
							data-testid={`tenant-invitation-menu-${entry.key}`}
							onClick={entry.onSelect}
						>
							<entry.icon className="size-[15px]" />
							<span>
								{entry.menuLabel}
								{entry.reason === null ? null : (
									<span className="block text-xs font-normal text-muted-foreground">
										{entry.reason}
									</span>
								)}
							</span>
						</DropdownMenuItem>
					</Fragment>
				))}
			</DataTableRowActions>
		</div>
	);
};

/**
 * Row actions of the pending invitations: resend (at once) and cancel (after a
 * confirmation). Each entry needs its own permission; both are closed, with
 * their reason, on an invitation granting the Owner role when the actor is not
 * an Owner (the API refuses it too, with 403 `cannot-act-on-owner-invitation`,
 * which is toasted with its cause like any refusal). An invitation whose end
 * has passed offers neither: the API refuses both with 409
 * `invitation-token-expired`.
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
	const reason = isClosedToActor(invitation, actor)
		? t('settings:invitation-owner-action-reason')
		: null;
	const variables = { tenantId, invitationId: invitation.id };
	const { email } = invitation;
	const entries: InvitationEntry[] = [];
	if (actor.can(TENANT_PERMISSION.invitationsResend)) {
		entries.push({
			key: 'resend',
			icon: IconMailForward,
			label: t('common:resend'),
			menuLabel: t('common:resend'),
			ariaLabel: t('settings:invitation-resend-for', { email }),
			reason,
			isPending: resend.isPending,
			onSelect: () => resend.mutate(variables),
		});
	}
	if (actor.can(TENANT_PERMISSION.invitationsRevoke)) {
		entries.push({
			key: 'cancel',
			icon: IconX,
			label: t('settings:invitation-cancel-short'),
			menuLabel: t('settings:invitation-cancel'),
			ariaLabel: t('settings:invitation-cancel-for', { email }),
			reason,
			isPending: revoke.isPending,
			onSelect: () => setIsCancelOpen(true),
		});
	}
	if (
		entries.length === 0 ||
		invitationDisplayStatus(invitation).status === 'expired'
	) {
		return null;
	}

	return (
		<>
			<InvitationButtons entries={entries} />
			<InvitationMenu entries={entries} email={email} id={invitation.id} />
			<ConfirmDialog
				isOpen={isCancelOpen}
				title={t('settings:invitation-cancel-title', { email })}
				description={t('settings:invitation-cancel-description')}
				confirmLabel={t('settings:invitation-cancel')}
				cancelLabel={t('settings:invitation-cancel-keep')}
				tone="danger"
				isPending={revoke.isPending}
				onConfirm={() =>
					// Refusals are toasted by the MutationCache; the dialog closes
					// either way so the row can be retried.
					revoke.mutate(variables, { onSettled: () => setIsCancelOpen(false) })
				}
				onOpenChange={setIsCancelOpen}
			/>
		</>
	);
};
