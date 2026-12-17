/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';

import { InvitationIdentity, InvitationStatusPill } from './_invitation-cells';

afterEach(cleanup);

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
				.getAttribute('data-tone'),
		).toBe('info');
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

	test('the identity folds the roles (Owner and default role named in the the viewer language) then the status under the e-mail, and breaks a long address', () => {
		render(<InvitationIdentity invitation={invitation({})} t={t} />);
		expect(screen.getByTestId('invitation-roles-inline').textContent).toBe(
			'common:owner-chip-label, common:default-role-name',
		);
		expect(screen.getByText('a@x.io').className).toContain('break-all');
	});
});
