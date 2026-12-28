/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { DataTablePhoneCards } from '~/components/table/data-table-phone-cards';
import type { StaffTenantRoleRow } from '~/lib/query/staff-tenant-roles';

import { makeRolePhoneCard } from './_role-phone-card';

vi.mock('./_role-card', () => ({
	RoleRowActions: ({ role }: { role: StaffTenantRoleRow }) => (
		<button type="button">{`menu ${role.name}`}</button>
	),
}));

afterEach(cleanup);

const role: StaffTenantRoleRow = {
	id: 'role-1',
	name: 'Editor',
	description: 'Writes posts',
	isDefault: false,
	isFullAccess: false,
	userAccountCount: 4,
	permissionsCount: 12,
};

const show = (open = vi.fn<(id: string) => void>()) => {
	render(
		<DataTablePhoneCards
			testId="t"
			rows={[role]}
			card={makeRolePhoneCard({
				tenantId: 'tenant-1',
				t: (key) => key,
				openRole: open,
				onEditRequest: vi.fn<(role: StaffTenantRoleRow) => void>(),
				onDeleteRequest: vi.fn<(role: StaffTenantRoleRow) => void>(),
			})}
		/>,
	);
	return open;
};

describe('tenant role phone card', () => {
	test('shows the name, description, type, member count, permission count and menu', () => {
		show();

		expect(screen.getByText('Editor')).toBeTruthy();
		expect(screen.getByText('Writes posts')).toBeTruthy();
		expect(screen.getByText('custom')).toBeTruthy();
		expect(screen.getByText('members')).toBeTruthy();
		expect(screen.getByText('4')).toBeTruthy();
		expect(screen.getByText('permissions')).toBeTruthy();
		expect(screen.getByText('12')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'menu Editor' })).toBeTruthy();
	});

	test('the card opens the role, the menu does not', () => {
		const open = show();

		fireEvent.click(screen.getByRole('button', { name: 'menu Editor' }));
		expect(open).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole('link', { name: 'list-open-row' }));
		expect(open).toHaveBeenCalledWith('role-1');
	});
});
