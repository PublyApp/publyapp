import { IconMailForward, IconX, type TablerIcon } from '@tabler/icons-react';
import { Fragment, useId, useState } from 'react';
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

import { invitationEffectiveStatus } from './_invitation-expiry';

/** Who is acting; `hasFullAccess` is the `*` grant (an Owner). */
export type InvitationActor = Pick<
	EffectivePermissions,
	'can' | 'hasFullAccess'
>;

/** Why a closed action is closed: the API said so; the wording only tells an Owner invitation apart. */
const closedReason = (
	isClosed: boolean,
	invitation: StaffTenantInvitationRow,
	t: (key: string) => string,
): string | null => {
	if (!isClosed) {
		return null;
	}

	if (invitation.roles.some((role) => role.isFullAccess)) {
		return t('settings:invitation-owner-action-reason');
	}

	return t('common:role-unavailable-for-you');
};

/** One entry of the row: the desktop buttons and the phone menu read the same list. */
type InvitationEntry = {
	key: 'resend' | 'cancel';
	icon: TablerIcon;
	label: string;
	menuLabel: string;
	ariaLabel: string;
	reason: string | null;
	isPending: boolean;
	onSelect: () => void;
};

const BUTTON_CLASS = 'h-7 px-2.5 text-xs';
const CANCEL_CLASS =
	'border-(--radan-ui-status-breached-border) text-(--radan-ui-status-breached-foreground) hover:bg-(--radan-ui-status-breached-background)';
const buttonClass = (key: string) =>
	key === 'cancel' ? `${BUTTON_CLASS} ${CANCEL_CLASS}` : BUTTON_CLASS;

/** Desktop: the two buttons; a closed one's reason is also written under them (no tooltip on touch). */
const InvitationButtons = ({
	entries,
	reason,
}: {
	entries: InvitationEntry[];
	reason: string | null;
}) => (
	<div className="flex flex-col items-end gap-1 [[data-hidden-columns~=roles]_&]:hidden">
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

/** Phone: the same entries in the row menu; the reason is written once under them. */
const InvitationMenu = ({
	entries,
	reason,
	email,
	id,
}: {
	entries: InvitationEntry[];
	reason: string | null;
	email: string;
	id: string;
}) => {
	const { t } = useTranslation('common');
	const reasonId = useId();

	return (
		<div className="hidden [[data-hidden-columns~=roles]_&]:block">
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
							aria-describedby={entry.reason === null ? undefined : reasonId}
							data-testid={`tenant-invitation-menu-${entry.key}`}
							onClick={entry.onSelect}
						>
							<entry.icon className="size-[15px]" />
							{entry.menuLabel}
						</DropdownMenuItem>
					</Fragment>
				))}
				{reason === null ? null : (
					<p
						id={reasonId}
						className="border-t border-border px-2 pt-2 pb-1 text-xs text-muted-foreground"
					>
						{reason}
					</p>
				)}
			</DataTableRowActions>
		</div>
	);
};

/** Resend (at once) and cancel (after a confirmation), each with its own permission,
 * both closed with their reason on an Owner invitation for a non-Owner; none once expired. */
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
	// The API's answers for this viewer; no answer (null) closes nothing.
	const resendReason = closedReason(
		invitation.canSend === false,
		invitation,
		t,
	);
	const cancelReason = closedReason(
		invitation.canRevoke === false,
		invitation,
		t,
	);
	const reason = resendReason ?? cancelReason;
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
			reason: resendReason,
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
			reason: cancelReason,
			isPending: revoke.isPending,
			onSelect: () => setIsCancelOpen(true),
		});
	}
	if (
		entries.length === 0 ||
		invitationEffectiveStatus(invitation) === 'expired'
	) {
		return null;
	}

	return (
		<>
			<InvitationButtons entries={entries} reason={reason} />
			<InvitationMenu
				entries={entries}
				reason={reason}
				email={email}
				id={invitation.id}
			/>
			<ConfirmDialog
				isOpen={isCancelOpen}
				title={t('settings:invitation-cancel-title', { email })}
				description={t('settings:invitation-cancel-description')}
				confirmLabel={t('settings:invitation-cancel')}
				cancelLabel={t('settings:invitation-cancel-keep')}
				tone="danger"
				isPending={revoke.isPending}
				finalFocus={() => {
					// The phone menu button when on screen; on desktop focus returns by default.
					const menu = document.querySelector<HTMLElement>(
						`[data-testid="tenant-invitation-actions-${invitation.id}"]`,
					);
					return menu?.offsetParent ? menu : null;
				}}
				onConfirm={() =>
					// Refusals are toasted by the MutationCache; the dialog closes either way.
					revoke.mutate(variables, { onSettled: () => setIsCancelOpen(false) })
				}
				onOpenChange={setIsCancelOpen}
			/>
		</>
	);
};
