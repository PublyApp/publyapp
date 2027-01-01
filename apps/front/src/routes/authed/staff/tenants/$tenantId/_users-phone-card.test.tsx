/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { DataTablePhoneCards } from '~/components/table/data-table-phone-cards';
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';

import { makeTenantUserCard } from './_users-phone-card';

vi.mock('./_users-row-actions', () => ({
	TenantUserRowActions: ({ user }: { user: StaffTenantUserRow }) => (
		<button type="button">{`menu ${user.displayName}`}</button>
	),
}));

afterEach(cleanup);

const user = (over: Partial<StaffTenantUserRow> = {}): StaffTenantUserRow => ({
	id: 'user-1',
	userAccountId: 'account-1',
	firstName: 'Ada',
	lastName: 'Lovelace',
	email: 'ada@example.com',
	isFullAccess: false,
	canBeChanged: true,
	canBeEdited: true,
	roles: ['Editor'],
	roleItems: [
		{ id: 'r1', name: 'Editor', isDefault: false, isFullAccess: false },
	],
	status: 'Active',
	avatarUrl: null,
	displayName: 'Ada Lovelace',
	...over,
});

const show = (open = vi.fn<(id: string) => void>()) => {
	render(
		<DataTablePhoneCards
			testId="t"
			rows={[user()]}
			card={makeTenantUserCard({
				tenantId: 'tenant-1',
				t: (key) => key,
				openUser: open,
				onSessionExpired: vi.fn<() => void>(),
			})}
		/>,
	);
	return open;
};

describe('tenant member phone card', () => {
	test('shows the name, e-mail, status, roles and the row menu', () => {
		show();

		expect(screen.getByText('Ada Lovelace')).toBeTruthy();
		expect(screen.getByText('ada@example.com')).toBeTruthy();
		expect(screen.getByText('status-active')).toBeTruthy();
		expect(screen.getByText('list-roles')).toBeTruthy();
		expect(screen.getByText('Editor')).toBeTruthy();
		expect(
			screen.getByRole('button', { name: 'menu Ada Lovelace' }),
		).toBeTruthy();
	});

	test('the card opens the member, the menu does not', () => {
		const open = show();

		fireEvent.click(screen.getByRole('button', { name: 'menu Ada Lovelace' }));
		expect(open).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole('link', { name: 'list-open-row' }));
		expect(open).toHaveBeenCalledWith('user-1');
	});
});
