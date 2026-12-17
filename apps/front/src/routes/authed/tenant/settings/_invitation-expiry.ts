import {
	type InvitationDisplayStatus,
	normalizeInvitationStatus,
} from '~/components/members/invitation-status';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';

export type Translate = (
	key: string,
	options?: Record<string, unknown>,
) => string;

const MS_PER_DAY = 86_400_000;

/** The calendar day of an instant in `timeZone` (the device's when omitted), as
 * a day number: two instants are « the same day » or « the next day » for the
 * person reading the page, not 24 hours apart. */
const toDayNumber = (date: Date, timeZone?: string): number => {
	const [year = 0, month = 1, day = 1] = new Intl.DateTimeFormat('en-CA', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
	})
		.format(date)
		.split('-')
		.map(Number);

	return Date.UTC(year, month - 1, day) / MS_PER_DAY;
};

/** « Invitée aujourd'hui / il y a 2 jours par Admin »: who sent it and when,
 * counted in calendar days. */
export const invitationSentLine = (
	invitation: StaffTenantInvitationRow,
	t: Translate,
	now: number = Date.now(),
	timeZone?: string,
): string => {
	const name = invitation.invitedByName;
	if (!invitation.createdAt) {
		return name;
	}
	const days = Math.max(
		toDayNumber(new Date(now), timeZone) -
			toDayNumber(invitation.createdAt, timeZone),
		0,
	);
	if (days === 0) {
		return t('settings:invitation-sent-today-by', { name });
	}

	return t('settings:invitation-sent-by', { count: days, name });
};

export type InvitationExpiry =
	| { kind: 'expired' }
	| { kind: 'today' }
	| { kind: 'tomorrow' }
	| { kind: 'days'; count: number };

type PendingExpiry = Exclude<InvitationExpiry, { kind: 'expired' }>;

/** When a pending invitation ends, in calendar days: « today » up to midnight,
 * « tomorrow » the whole next day, then a number of days. */
export const invitationExpiry = (
	expiresAt: Date,
	now: number = Date.now(),
	timeZone?: string,
): InvitationExpiry => {
	if (expiresAt.getTime() <= now) {
		return { kind: 'expired' };
	}
	const days =
		toDayNumber(expiresAt, timeZone) - toDayNumber(new Date(now), timeZone);
	if (days <= 0) {
		return { kind: 'today' };
	}
	if (days === 1) {
		return { kind: 'tomorrow' };
	}

	return { kind: 'days', count: days };
};

/** The pill text of a pending invitation's expiry. */
export const invitationExpiryLabel = (
	expiry: PendingExpiry,
	t: Translate,
): string => {
	switch (expiry.kind) {
		case 'today':
			return t('settings:invitation-expires-today');
		case 'tomorrow':
			return t('settings:invitation-expires-tomorrow');
		case 'days':
			return t('common:dashboard-expires-in-days', { count: expiry.count });
	}
};

type InvitationDisplay = {
	status: InvitationDisplayStatus;
	expiry: PendingExpiry | null;
};

/** What a row shows and what it may do: a pending invitation whose end has
 * passed (the page was left open) is expired, whatever its stored status says. */
export const invitationDisplayStatus = (
	invitation: StaffTenantInvitationRow,
	now: number = Date.now(),
	timeZone?: string,
): InvitationDisplay => {
	const status = normalizeInvitationStatus(invitation.status);
	if (status !== 'pending' || !invitation.expiresAt) {
		return { status, expiry: null };
	}
	const expiry = invitationExpiry(invitation.expiresAt, now, timeZone);
	if (expiry.kind === 'expired') {
		return { status: 'expired', expiry: null };
	}

	return { status, expiry };
};
