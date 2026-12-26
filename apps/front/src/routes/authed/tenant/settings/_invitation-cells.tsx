import {
	formatTenantInvitationStatusLabel,
	tenantInvitationStatusTone,
} from '~/components/members/invitation-status';
import { MemberIdentityBody } from '~/components/members/member-identity';
import { StatusPill } from '~/components/ui/product-page';
import { useNow } from '~/lib/hooks/use-now';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';
import { displayRoleName } from '~/lib/roles/display-role';

import {
	invitationDaysLeft,
	invitationEffectiveStatus,
	invitationExpiryLabel,
	invitationSentLine,
	type Translate,
} from './_invitation-expiry';

/** « Expire demain » (amber from the last day), else the plain status. */
export const InvitationStatusPill = ({
	invitation,
	t,
}: {
	invitation: StaffTenantInvitationRow;
	t: Translate;
}) => {
	const days = invitationDaysLeft(invitation, useNow());
	if (days === null) {
		const status = invitationEffectiveStatus(invitation);

		return (
			<StatusPill tone={tenantInvitationStatusTone(status)}>
				{formatTenantInvitationStatusLabel(status, (key) => t(`common:${key}`))}
			</StatusPill>
		);
	}

	return (
		<StatusPill tone={days >= 2 ? 'info' : 'warning'}>
			{invitationExpiryLabel(days, t)}
		</StatusPill>
	);
};

/** The invitee cell; once the roles and status columns are hidden they fold under it. */
export const InvitationIdentity = ({
	invitation,
	t,
}: {
	invitation: StaffTenantInvitationRow;
	t: Translate;
}) => (
	<div className="flex min-w-0 items-center gap-2.5">
		<MemberIdentityBody
			person={{
				displayName: invitation.email,
				email: invitationSentLine(invitation, t),
			}}
			nameClassName="block truncate text-[13px] font-medium text-foreground [[data-hidden-columns~=roles]_&]:overflow-visible [[data-hidden-columns~=roles]_&]:break-words [[data-hidden-columns~=roles]_&]:whitespace-normal"
			detailClassName="break-words"
		>
			{invitation.roles.length > 0 ? (
				<span
					data-testid="invitation-roles-inline"
					className="hidden text-xs break-words text-muted-foreground [[data-hidden-columns~=roles]_&]:block"
				>
					{invitation.roles.map((role) => displayRoleName(role, t)).join(', ')}
				</span>
			) : null}
			<span className="hidden pt-1 [[data-hidden-columns~=status]_&]:block">
				<InvitationStatusPill invitation={invitation} t={t} />
			</span>
		</MemberIdentityBody>
	</div>
);
