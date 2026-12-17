import { describe, expect, test } from 'vitest';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';

import {
	invitationExpiry,
	invitationExpiryLabel,
	invitationSentLine,
} from './_invitation-expiry';

// Antananarivo is UTC+3: 21:00Z is midnight there.
const TZ = 'Indian/Antananarivo';
const at = (iso: string) => new Date(iso);
const t = (key: string, options?: Record<string, unknown>) =>
	`${key}:${JSON.stringify(options ?? {})}`;

describe('invitationExpiry', () => {
	test('an invitation ending later the same day expires today, even 15 hours away', () => {
		const now = at('2026-12-17T05:00:00Z').getTime(); // 08:00 local
		const expiry = invitationExpiry(at('2026-12-17T20:00:00Z'), now, TZ); // 23:00 local

		expect(expiry).toEqual({ kind: 'today' });
	});

	test('around local midnight: 23:59 -> 00:01 is tomorrow, 23:00 -> 23:59 is today', () => {
		const lateEvening = at('2026-12-17T20:59:00Z').getTime(); // 23:59 local

		expect(
			invitationExpiry(at('2026-12-17T21:01:00Z'), lateEvening, TZ),
		).toEqual({ kind: 'tomorrow' });
		expect(
			invitationExpiry(at('2026-12-17T20:59:30Z'), lateEvening, TZ),
		).toEqual({ kind: 'today' });
	});

	test('the same instants fall on other days in another time zone', () => {
		const now = at('2026-12-17T20:59:00Z').getTime();

		expect(invitationExpiry(at('2026-12-17T21:01:00Z'), now, 'UTC')).toEqual({
			kind: 'today',
		});
	});

	test('tomorrow lasts the whole next day, then counts days', () => {
		const now = at('2026-12-17T05:00:00Z').getTime();

		expect(invitationExpiry(at('2026-12-18T20:59:00Z'), now, TZ)).toEqual({
			kind: 'tomorrow',
		});
		expect(invitationExpiry(at('2026-12-19T09:00:00Z'), now, TZ)).toEqual({
			kind: 'days',
			count: 2,
		});
	});

	test('an instant already past is expired', () => {
		const now = at('2026-12-17T05:00:00Z').getTime();

		expect(invitationExpiry(at('2026-12-17T05:00:00Z'), now, TZ)).toEqual({
			kind: 'expired',
		});
	});
});

describe('invitationExpiryLabel', () => {
	test('says today, tomorrow or the number of days', () => {
		expect(invitationExpiryLabel({ kind: 'today' }, t)).toContain(
			'invitation-expires-today',
		);
		expect(invitationExpiryLabel({ kind: 'tomorrow' }, t)).toContain(
			'invitation-expires-tomorrow',
		);
		expect(invitationExpiryLabel({ kind: 'days', count: 3 }, t)).toContain(
			'"count":3',
		);
	});
});

describe('invitationSentLine', () => {
	const invitation = (createdAt: string | null) =>
		({
			createdAt: createdAt === null ? null : at(createdAt),
			invitedByName: 'Admin',
		}) as StaffTenantInvitationRow;

	test('yesterday evening is yesterday, not today', () => {
		const now = at('2026-12-17T05:00:00Z').getTime(); // 08:00 local

		expect(
			invitationSentLine(invitation('2026-12-16T18:00:00Z'), t, now, TZ),
		).toContain('invitation-sent-by:{"count":1');
		expect(
			invitationSentLine(invitation('2026-12-17T02:00:00Z'), t, now, TZ),
		).toContain('invitation-sent-today-by');
	});

	test('falls back to the inviter alone without a creation date', () => {
		expect(invitationSentLine(invitation(null), t)).toBe('Admin');
	});
});
