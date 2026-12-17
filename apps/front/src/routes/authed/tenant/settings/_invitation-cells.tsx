import { formatTenantInvitationStatusLabel } from '~/components/members/invitation-status';
import { MemberIdentityBody } from '~/components/members/member-identity';
import { StatusPill } from '~/components/ui/product-page';
import { statusPillTone } from '~/components/ui/status-tone';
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
	useNow(); // redraws at local midnight: « tomorrow » becomes « today »
	const days = invitationDaysLeft(invitation);
	if (days === null) {
		const status = invitationEffectiveStatus(invitation);

		return (
			<StatusPill tone={statusPillTone(status)}>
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

/** The invitee cell; below 768 px the roles and status columns fold under it. */
export const InvitationIdentity = ({
	invitation,
	t,
}: {
	invitation: StaffTenantInvitationRow;
	t: Translate;
}) => {
	useNow(); // the sent line counts calendar days: redraw at midnight

	return (
		<div className="flex min-w-0 items-center gap-2.5">
			<MemberIdentityBody
				person={{
					displayName: invitation.email,
					email: invitationSentLine(invitation, t),
				}}
				nameClassName="block text-sm font-medium break-all text-foreground md:truncate"
			>
				{invitation.roles.length > 0 ? (
					<span
						data-testid="invitation-roles-inline"
						className="block text-xs break-words text-muted-foreground md:hidden"
					>
						{invitation.roles
							.map((role) => displayRoleName(role, t))
							.join(', ')}
					</span>
				) : null}
				<span className="block pt-1 md:hidden">
					<InvitationStatusPill invitation={invitation} t={t} />
				</span>
			</MemberIdentityBody>
		</div>
	);
};
