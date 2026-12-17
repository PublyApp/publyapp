import { IconMailForward, IconX, type TablerIcon } from '@tabler/icons-react';
import { Fragment, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DataTableRowActions } from '~/components/table/row-actions';
import { Button } from '~/components/ui/button';
import { ConfirmDialog } from '~/components/ui/confirm-dialog';
import {
	DropdownMenuItem,
	DropdownMenuSeparator,
} from '~/components/ui/dropdown-menu';
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from '~/components/ui/tooltip';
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

/** One entry of the row: data, so the buttons (desktop) and the menu (phone) read the same list. */
type InvitationEntry = {
	key: 'resend' | 'cancel';
	icon: TablerIcon;
	label: string;
	/** The full accessible name when the visible label is short. */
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

/** An entry that stays visible but closed, with its reason (desktop tooltip + screen reader). */
const ClosedButtonHint = ({
	entry,
	reason,
}: {
	entry: InvitationEntry;
	reason: string;
}) => {
	const hintId = useId();

	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<Button
						type="button"
						variant="outline"
						size="sm"
						aria-label={entry.ariaLabel}
						aria-disabled
						aria-describedby={hintId}
						data-testid={`tenant-invitation-action-${entry.key}`}
						className={`${buttonClass(entry.key)} aria-disabled:cursor-not-allowed aria-disabled:opacity-50`}
					/>
				}
			>
				{entry.key === 'cancel' ? null : <entry.icon className="size-[14px]" />}
				{entry.label}
				<span id={hintId} className="sr-only">
					{reason}
				</span>
			</TooltipTrigger>
			<TooltipContent>{reason}</TooltipContent>
		</Tooltip>
	);
};

/** Desktop: the two visible buttons of the design. */
const InvitationButtons = ({ entries }: { entries: InvitationEntry[] }) => (
	<div className="flex items-center justify-end gap-2 px-3 max-md:hidden">
		{entries.map((entry) =>
			entry.reason === null ? (
				<Button
					key={entry.key}
					type="button"
					variant="outline"
					size="sm"
					className={buttonClass(entry.key)}
					aria-label={entry.ariaLabel}
					loading={entry.isPending}
					data-testid={`tenant-invitation-action-${entry.key}`}
					onClick={entry.onSelect}
				>
					{entry.key === 'cancel' ? null : (
						<entry.icon className="size-[14px]" />
					)}
					{entry.label}
				</Button>
			) : (
				<ClosedButtonHint key={entry.key} entry={entry} reason={entry.reason} />
			),
		)}
	</div>
);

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
								{entry.label}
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
 * which is toasted with its cause like any refusal).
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
	const entries: InvitationEntry[] = [];
	if (actor.can(TENANT_PERMISSION.invitationsResend)) {
		entries.push({
			key: 'resend',
			icon: IconMailForward,
			label: t('common:resend'),
			ariaLabel: t('common:resend'),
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
			ariaLabel: t('settings:invitation-cancel'),
			reason,
			isPending: revoke.isPending,
			onSelect: () => setIsCancelOpen(true),
		});
	}
	if (entries.length === 0) {
		return null;
	}

	return (
		<>
			<InvitationButtons entries={entries} />
			<InvitationMenu
				entries={entries}
				email={invitation.email}
				id={invitation.id}
			/>
			<ConfirmDialog
				isOpen={isCancelOpen}
				title={t('settings:invitation-cancel-title', {
					email: invitation.email,
				})}
				description={t('common:revoke-invitation-confirm-description')}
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
