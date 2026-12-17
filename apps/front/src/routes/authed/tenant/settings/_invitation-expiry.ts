import { normalizeInvitationStatus } from '~/components/members/invitation-status';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';

export type Translate = (
	key: string,
	options?: Record<string, unknown>,
) => string;

const MS_PER_DAY = 86_400_000;

/** The calendar day of an instant in `timeZone` (the device's when omitted), as
 * a day number: « today » and « tomorrow » follow midnight, not 24 hours. */
const toDayNumber = (date: Date, timeZone?: string) =>
	Date.parse(date.toLocaleDateString('en-CA', { timeZone })) / MS_PER_DAY;

/** « Invitée il y a 2 jours par Admin »: who sent it and when, in calendar days. */
export const invitationSentLine = (
	invitation: StaffTenantInvitationRow,
	t: Translate,
	now: number = Date.now(),
	timeZone?: string,
) => {
	const name = invitation.invitedByName;
	if (!invitation.createdAt) {
		return name;
	}
	const count = Math.max(
		toDayNumber(new Date(now), timeZone) -
			toDayNumber(invitation.createdAt, timeZone),
		0,
	);

	return t(
		count === 0
			? 'settings:invitation-sent-today-by'
			: 'settings:invitation-sent-by',
		{ count, name },
	);
};

export const invitationEffectiveStatus = (
	invitation: StaffTenantInvitationRow,
	now: number = Date.now(),
) => {
	const status = normalizeInvitationStatus(invitation.status);
	const isPastEnd = (invitation.expiresAt?.getTime() ?? Infinity) <= now;

	return status === 'pending' && isPastEnd ? 'expired' : status;
};

/** Calendar days left of a pending invitation (0 = today), else null. */
export const invitationDaysLeft = (
	invitation: StaffTenantInvitationRow,
	// The day comes in as a value (`useNow`), so a memoised caller recomputes at midnight.
	today: Date,
	{ now = Date.now(), timeZone }: { now?: number; timeZone?: string } = {},
) => {
	const { expiresAt } = invitation;
	if (invitationEffectiveStatus(invitation, now) !== 'pending' || !expiresAt) {
		return null;
	}

	return Math.max(
		toDayNumber(expiresAt, timeZone) - toDayNumber(today, timeZone),
		0,
	);
};

export const invitationExpiryLabel = (days: number, t: Translate) => {
	if (days <= 1) {
		return t(
			days === 0
				? 'settings:invitation-expires-today'
				: 'settings:invitation-expires-tomorrow',
		);
	}

	return t('common:dashboard-expires-in-days', { count: days });
};
