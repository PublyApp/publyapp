/**
 * @vitest-environment jsdom
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';

import { InvitationIdentity, InvitationStatusPill } from './_invitation-cells';

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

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
		roles: [
			{ id: 'r1', name: 'Owner', isFullAccess: true, isDefault: false },
			{ id: 'r2', name: 'Default role', isFullAccess: false, isDefault: true },
		],
		createdAt: new Date(Date.now() - 2 * 86_400_000),
		expiresAt: new Date(Date.now() + 5 * 86_400_000),
		...overrides,
	}) as StaffTenantInvitationRow;

describe('invitation cells', () => {
	test('a pending invitation reads as its expiry, amber on the last days', () => {
		render(<InvitationStatusPill invitation={invitation({})} t={t} />);
		expect(
			screen
				.getByText('common:dashboard-expires-in-days:5')
				.closest('[data-tone]')
				?.getAttribute('data-tone'),
		).toBe('info');
	});

	test('« tomorrow » becomes « today » when the page stays open past local midnight', () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date(2026, 11, 17, 23, 59, 30));
		render(
			<InvitationStatusPill
				invitation={invitation({ expiresAt: new Date(2026, 11, 18, 12, 0) })}
				t={t}
			/>,
		);
		expect(
			screen.getByText('settings:invitation-expires-tomorrow'),
		).toBeTruthy();

		act(() => {
			vi.advanceTimersByTime(60_000);
		});
		expect(screen.getByText('settings:invitation-expires-today')).toBeTruthy();
	});

	test('a pending invitation whose end has passed reads as expired', () => {
		render(
			<InvitationStatusPill
				invitation={invitation({ expiresAt: new Date(Date.now() - 1000) })}
				t={t}
			/>,
		);
		expect(screen.getByText('common:expired')).toBeTruthy();
	});

	test('the identity folds the roles (Owner and default role named in the the viewer language) then the status under the e-mail, and wraps a long address once they are hidden and truncates it otherwise', () => {
		render(<InvitationIdentity invitation={invitation({})} t={t} />);
		expect(screen.getByTestId('invitation-roles-inline').textContent).toBe(
			'common:owner-chip-label, common:default-role-name',
		);
		const email = screen.getByText('a@x.io');
		expect(email.className).toContain('truncate');
		expect(email.className).toContain('[data-hidden-columns~=roles]');
		expect(email.className).toContain('text-[13px]');
		expect(email.getAttribute('title')).toBe('a@x.io');
		// The sent line wraps instead of being cut.
		expect(email.nextElementSibling?.className).toContain('break-words');
	});
});
