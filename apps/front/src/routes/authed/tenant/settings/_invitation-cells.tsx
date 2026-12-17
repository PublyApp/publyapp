import {
	formatTenantInvitationStatusLabel,
	normalizeInvitationStatus,
} from '~/components/members/invitation-status';
import { MemberIdentityBody } from '~/components/members/member-identity';
import { StatusPill } from '~/components/ui/product-page';
import { statusPillTone } from '~/components/ui/status-tone';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';

type Translate = (key: string, options?: Record<string, unknown>) => string;

const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

/** « Invitée il y a 2 jours par Admin »: who sent it and when. */
export const invitationSentLine = (
	invitation: StaffTenantInvitationRow,
	t: Translate,
	now: number = Date.now(),
): string => {
	const days = invitation.createdAt
		? Math.max(
				Math.floor((now - invitation.createdAt.getTime()) / MS_PER_DAY),
				0,
			)
		: null;
	const name = invitation.invitedByName;
	if (days === null) {
		return name;
	}

	if (days === 0) {
		return t('settings:invitation-sent-today-by', { name });
	}

	return t('settings:invitation-sent-by', { count: days, name });
};

const expiryLabel = (remaining: number, t: Translate): string => {
	if (remaining < MS_PER_DAY / 2) {
		return t('common:dashboard-expires-in-hours', {
			count: Math.ceil(remaining / MS_PER_HOUR),
		});
	}
	if (remaining <= MS_PER_DAY) {
		return t('settings:invitation-expires-tomorrow');
	}

	return t('common:dashboard-expires-in-days', {
		count: Math.ceil(remaining / MS_PER_DAY),
	});
};

/** « Expire dans 5 jours » (amber from the last day), else the plain status. */
export const invitationStatusPill = (
	invitation: StaffTenantInvitationRow,
	t: Translate,
	now: number = Date.now(),
) => {
	const status = normalizeInvitationStatus(invitation.status);
	const remaining = invitation.expiresAt
		? invitation.expiresAt.getTime() - now
		: null;
	if (status !== 'pending' || remaining === null || remaining <= 0) {
		return (
			<StatusPill tone={statusPillTone(status)}>
				{formatTenantInvitationStatusLabel(status, (key) => t(`common:${key}`))}
			</StatusPill>
		);
	}

	const isLastDay = remaining <= MS_PER_DAY;
	const label = expiryLabel(remaining, t);

	return <StatusPill tone={isLastDay ? 'warning' : 'info'}>{label}</StatusPill>;
};

/** The invitee cell: avatar, e-mail, and the sent line under it. */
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
			nameClassName="block truncate text-sm font-medium text-foreground"
		>
			{/* The status column is hidden below 768 px: it goes under the sent line. */}
			<span className="block pt-1 md:hidden">
				{invitationStatusPill(invitation, t)}
			</span>
		</MemberIdentityBody>
	</div>
);
