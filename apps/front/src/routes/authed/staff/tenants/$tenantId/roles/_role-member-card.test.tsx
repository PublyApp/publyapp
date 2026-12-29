/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { DataTablePhoneCards } from '~/components/table/data-table-phone-cards';
import type { StaffTenantRoleMemberRow } from '~/lib/query/staff-tenant-roles';

import { makeRoleMemberCard } from './_role-member-card';

afterEach(cleanup);

const member = (
	over: Partial<StaffTenantRoleMemberRow> = {},
): StaffTenantRoleMemberRow => ({
	id: 'account-1',
	userId: 'user-1',
	email: 'ada@example.com',
	firstName: 'Ada',
	lastName: 'Lovelace',
	avatarUrl: null,
	status: 'Active',
	isFullAccess: false,
	otherRoles: [
		{ id: 'r1', name: 'Editor' },
		{ id: 'r2', name: 'Reader' },
	],
	joinedAt: new Date('2026-05-03T00:00:00Z'),
	displayName: 'Ada Lovelace',
	...over,
});

const show = (
	rows: StaffTenantRoleMemberRow[],
	open = vi.fn<(id: string) => void>(),
) => {
	render(
		<DataTablePhoneCards
			testId="t"
			rows={rows}
			card={makeRoleMemberCard((key) => key, 'en', open)}
		/>,
	);
	return open;
};

describe('role member phone card', () => {
	test('names the member and lists every other role, not a "+N"', () => {
		show([member()]);

		expect(screen.getByText('Ada Lovelace')).toBeTruthy();
		expect(screen.getByText('ada@example.com')).toBeTruthy();
		expect(screen.getByText('Editor, Reader')).toBeTruthy();
		expect(screen.queryByText('+1')).toBeNull();
		expect(screen.getByText('member-since')).toBeTruthy();
		expect(screen.getByText('access')).toBeTruthy();
		expect(screen.getByText('standard-access')).toBeTruthy();
		expect(screen.getByText('status-active')).toBeTruthy();
	});

	test('says when there is no other role', () => {
		show([member({ otherRoles: [] })]);

		expect(screen.getByText('staff-tenant-roles:no-other-roles')).toBeTruthy();
	});

	test('the card opens the member by the global user id', () => {
		const open = show([member()]);

		fireEvent.click(screen.getByRole('link', { name: 'list-open-row' }));
		expect(open).toHaveBeenCalledWith('user-1');
	});
});
