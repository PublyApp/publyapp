import { describe, expect, test } from 'vitest';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';

import {
	invitationDaysLeft,
	invitationEffectiveStatus,
	invitationExpiryLabel,
	invitationSentLine,
} from './_invitation-expiry';

// Antananarivo is UTC+3: 21:00Z is midnight there.
const TZ = 'Indian/Antananarivo';
const at = (iso: string) => new Date(iso);
const t = (key: string, options?: Record<string, unknown>) =>
	`${key}:${JSON.stringify(options ?? {})}`;
const invitation = (
	overrides: Partial<StaffTenantInvitationRow>,
): StaffTenantInvitationRow =>
	({
		status: 'Pending',
		invitedByName: 'Admin',
		createdAt: null,
		expiresAt: null,
		...overrides,
	}) as StaffTenantInvitationRow;
const daysLeft = (expiresAt: string, now: string) =>
	invitationDaysLeft(invitation({ expiresAt: at(expiresAt) }), at(now), {
		now: at(now).getTime(),
		timeZone: TZ,
	});

describe('invitationDaysLeft', () => {
	test('later the same local day is today, even 15 hours away', () => {
		expect(daysLeft('2026-12-17T20:00:00Z', '2026-12-17T05:00:00Z')).toBe(0);
	});

	test('around local midnight: 23:59 -> 00:01 is tomorrow, 23:59 -> 23:59:30 is today', () => {
		const now = '2026-12-17T20:59:00Z'; // 23:59 local

		expect(daysLeft('2026-12-17T21:01:00Z', now)).toBe(1);
		expect(daysLeft('2026-12-17T20:59:30Z', now)).toBe(0);
	});

	test('tomorrow lasts the whole next day, then counts days', () => {
		const now = '2026-12-17T05:00:00Z';

		expect(daysLeft('2026-12-18T20:59:00Z', now)).toBe(1);
		expect(daysLeft('2026-12-19T09:00:00Z', now)).toBe(2);
	});

	test('a day of 23 or 25 hours still counts as one day (Paris time changes)', () => {
		const paris = (expiresAt: string, now: string) =>
			invitationDaysLeft(invitation({ expiresAt: at(expiresAt) }), at(now), {
				now: at(now).getTime(),
				timeZone: 'Europe/Paris',
			});

		// 23:30 on 28 March -> 23:30 on 29 March: 23 hours, clocks went forward.
		expect(paris('2026-03-29T21:30:00Z', '2026-03-28T22:30:00Z')).toBe(1);
		// 23:30 on 24 October -> 23:30 on 25 October: 25 hours, clocks went back.
		expect(paris('2026-10-25T22:30:00Z', '2026-10-24T21:30:00Z')).toBe(1);
		// 00:30 on 25 October (summer time) -> 23:30 the same day: today.
		expect(paris('2026-10-25T22:30:00Z', '2026-10-24T22:30:00Z')).toBe(0);
	});

	test('the same instants fall on other days in another time zone', () => {
		const now = at('2026-12-17T20:59:00Z').getTime();
		const ending = invitation({ expiresAt: at('2026-12-17T21:01:00Z') });

		expect(
			invitationDaysLeft(ending, new Date(now), { now, timeZone: 'UTC' }),
		).toBe(0);
	});

	test('an invitation past its end, or not pending, has no days left', () => {
		const now = at('2026-12-17T05:00:00Z').getTime();

		expect(
			invitationDaysLeft(
				invitation({ expiresAt: at('2026-12-17T05:00:00Z') }),
				new Date(now),
				{ now, timeZone: TZ },
			),
		).toBeNull();
		expect(
			invitationDaysLeft(
				invitation({
					status: 'Accepted',
					expiresAt: at('2026-12-20T00:00:00Z'),
				}),
				new Date(now),
				{ now, timeZone: TZ },
			),
		).toBeNull();
	});

	test('the day comes from the argument, so a new day changes the result without the clock', () => {
		const ending = invitation({ expiresAt: at('2026-12-18T10:00:00Z') });
		const now = at('2026-12-17T05:00:00Z').getTime();

		expect(
			invitationDaysLeft(ending, at('2026-12-17T05:00:00Z'), {
				now,
				timeZone: TZ,
			}),
		).toBe(1);
		expect(
			invitationDaysLeft(ending, at('2026-12-18T05:00:00Z'), {
				now,
				timeZone: TZ,
			}),
		).toBe(0);
	});
});

describe('invitationEffectiveStatus', () => {
	test('a pending invitation past its end is expired', () => {
		const now = at('2026-12-17T05:00:00Z').getTime();

		expect(
			invitationEffectiveStatus(
				invitation({ expiresAt: at('2026-12-17T04:00:00Z') }),
				now,
			),
		).toBe('expired');
		expect(
			invitationEffectiveStatus(
				invitation({ expiresAt: at('2026-12-18T04:00:00Z') }),
				now,
			),
		).toBe('pending');
	});
});

describe('invitationExpiryLabel', () => {
	test('says today, tomorrow or the number of days', () => {
		expect(invitationExpiryLabel(0, t)).toContain('invitation-expires-today');
		expect(invitationExpiryLabel(1, t)).toContain(
			'invitation-expires-tomorrow',
		);
		expect(invitationExpiryLabel(3, t)).toContain('"count":3');
	});
});

describe('invitationSentLine', () => {
	test('yesterday evening is yesterday, not today', () => {
		const now = at('2026-12-17T05:00:00Z').getTime(); // 08:00 local
		const sentAt = (iso: string) => invitation({ createdAt: at(iso) });

		expect(
			invitationSentLine(sentAt('2026-12-16T18:00:00Z'), t, now, TZ),
		).toContain('invitation-sent-by:{"count":1');
		expect(
			invitationSentLine(sentAt('2026-12-17T02:00:00Z'), t, now, TZ),
		).toContain('invitation-sent-today-by');
	});

	test('falls back to the inviter alone without a creation date', () => {
		expect(invitationSentLine(invitation({}), t)).toBe('Admin');
	});
});
