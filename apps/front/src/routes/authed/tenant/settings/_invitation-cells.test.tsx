/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';

import { invitationSentLine, invitationStatusPill } from './_invitation-cells';

afterEach(cleanup);

const NOW = Date.parse('2026-12-17T12:00:00Z');
const DAY = 86_400_000;
const t = (key: string, options?: Record<string, unknown>) =>
	options?.count === undefined ? key : `${key}:${options.count as number}`;

const invitation = (
	overrides: Partial<StaffTenantInvitationRow>,
): StaffTenantInvitationRow =>
	({
		id: 'i1',
		email: 'a@x.io',
		status: 'Pending',
		invitedByName: 'Admin',
		roleNames: [],
		createdAt: new Date(NOW - 2 * DAY),
		expiresAt: new Date(NOW + 5 * DAY),
		...overrides,
	}) as StaffTenantInvitationRow;

describe('invitation cells', () => {
	test('the sent line counts whole days, or says today', () => {
		expect(invitationSentLine(invitation({}), t, NOW)).toBe(
			'settings:invitation-sent-by:2',
		);
		expect(
			invitationSentLine(
				invitation({ createdAt: new Date(NOW - 3600) }),
				t,
				NOW,
			),
		).toBe('settings:invitation-sent-today-by');
		expect(invitationSentLine(invitation({ createdAt: null }), t, NOW)).toBe(
			'Admin',
		);
	});

	test.each([
		[5 * DAY, 'common:dashboard-expires-in-days:5', 'info'],
		[DAY, 'settings:invitation-expires-tomorrow', 'warning'],
		[3 * 3_600_000, 'common:dashboard-expires-in-hours:3', 'warning'],
	])(
		'a pending invitation expiring in %i ms reads as its expiry',
		(ms, label, tone) => {
			render(
				invitationStatusPill(
					invitation({ expiresAt: new Date(NOW + ms) }),
					t,
					NOW,
				),
			);
			const pill = screen.getByText(label);
			expect(pill.getAttribute('data-tone')).toBe(tone);
		},
	);

	test('an expired invitation shows its plain status', () => {
		render(
			invitationStatusPill(
				invitation({ status: 'Expired', expiresAt: new Date(NOW - DAY) }),
				t,
				NOW,
			),
		);
		expect(screen.getByText('common:expired')).toBeTruthy();
	});
});
