/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { DataTablePhoneCards } from '~/components/table/data-table-phone-cards';
import {
	isStaffTenantInvitationRevocable,
	type StaffTenantInvitationRow,
} from '~/lib/query/staff-tenant-invitations';

import { makeInvitationCard } from './_invitation-phone-card';

afterEach(cleanup);

const invitation = (
	over: Partial<StaffTenantInvitationRow> = {},
): StaffTenantInvitationRow => ({
	id: 'inv-1',
	email: 'new@example.com',
	status: 'Pending',
	scope: 'tenant',
	roleName: 'Editor',
	roles: [],
	roleNames: ['Editor'],
	invitedByName: 'Grace Hopper',
	acceptedAt: null,
	createdAt: null,
	expiresAt: new Date('2099-01-01T00:00:00Z'),
	...over,
});

const show = (row: StaffTenantInvitationRow) => {
	render(
		<DataTablePhoneCards
			testId="t"
			rows={[row]}
			card={makeInvitationCard({
				locale: 'en',
				t: (key) => key,
				isRevokePending: false,
				onRevoke: vi.fn<(row: StaffTenantInvitationRow) => void>(),
				mayRevoke: isStaffTenantInvitationRevocable,
			})}
		/>,
	);
};

describe('staff invitation phone card', () => {
	test('shows the address, status, role, expiry and who invited', () => {
		show(invitation());

		expect(screen.getByText('new@example.com')).toBeTruthy();
		expect(screen.getByText('role')).toBeTruthy();
		expect(screen.getByText('Editor')).toBeTruthy();
		expect(screen.getByText('expires')).toBeTruthy();
		expect(screen.getByText('pending')).toBeTruthy();
		expect(screen.getByText(/2099/)).toBeTruthy();
		expect(screen.getByText('invited-by')).toBeTruthy();
		expect(screen.getByText('Grace Hopper')).toBeTruthy();
	});

	test('every role has its own chip', () => {
		show(
			invitation({
				roles: [
					{ id: 'r1', name: 'Editor', isDefault: false, isFullAccess: false },
					{ id: 'r2', name: 'Approver', isDefault: false, isFullAccess: false },
					{ id: 'r3', name: 'Viewer', isDefault: false, isFullAccess: false },
				],
			}),
		);

		expect(screen.getByText('Editor')).toBeTruthy();
		expect(screen.getByText('Approver')).toBeTruthy();
		expect(screen.getByText('Viewer')).toBeTruthy();
	});

	test('a revocable invitation has its menu on the card, an accepted one has none', () => {
		show(invitation());
		expect(screen.getByRole('button', { name: 'actions-for' })).toBeTruthy();
		cleanup();

		show(invitation({ status: 'Accepted' }));
		expect(screen.queryByRole('button', { name: 'actions-for' })).toBeNull();
		expect(screen.getByText('no-actions-available')).toBeTruthy();
	});
});
