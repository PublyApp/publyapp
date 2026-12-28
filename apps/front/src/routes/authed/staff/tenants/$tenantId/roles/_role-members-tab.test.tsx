/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { StaffTenantRoleMemberRow } from '~/lib/query/staff-tenant-roles';
import { buildQueryResult } from '~/test-helpers/build-query-result';
import { stubWindowWidth } from '~/test-helpers/stub-window-width';

const MEMBERS: StaffTenantRoleMemberRow[] = [
	{
		id: 'account-1',
		userId: 'user-1',
		email: 'ada@example.com',
		firstName: 'Ada',
		lastName: 'Lovelace',
		avatarUrl: null,
		status: 'Active',
		isFullAccess: true,
		otherRoles: [{ id: 'role-1', name: 'Editors' }],
		joinedAt: new Date('2026-02-03T04:05:06Z'),
		displayName: 'Ada Lovelace',
	},
];

const mocks = vi.hoisted(() => ({
	query: undefined as unknown,
}));

vi.mock('@tanstack/react-router', () => ({
	Link: ({ children, to }: { children: ReactNode; to: string }) => (
		<a href={to}>{children}</a>
	),
}));
vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => key,
		i18n: { language: 'en' },
	}),
}));
vi.mock('~/lib/query/staff-tenant-roles', () => ({
	staffTenantRolesApi: { details: {}, members: {} },
	useStaffTenantRoleMembersQuery: () => mocks.query,
	toStaffTenantRoleMemberRows: () => MEMBERS,
}));
vi.mock('./$roleId/_assign-members-drawer', () => ({
	AssignMembersDrawer: () => null,
}));

import { RoleMembersTab } from './_role-members-tab';

beforeEach(() => {
	mocks.query = buildQueryResult({ data: { users: MEMBERS, count: 1 } });
	stubWindowWidth(390);
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const show = (onOpenMember = vi.fn<(userId: string) => void>()) => {
	render(
		<RoleMembersTab
			tenantId="tenant-1"
			roleId="role-1"
			memberCount={1}
			onSessionExpired={() => undefined}
			onOpenMember={onOpenMember}
		/>,
	);
	return onOpenMember;
};

describe('RoleMembersTab on a phone', () => {
	test('shows each member as a card with all its values and no table', () => {
		show();

		const cards = screen.getByTestId(
			'staff-tenant-role-members-table-phone-cards',
		);
		expect(screen.queryByRole('grid')).toBeNull();
		for (const text of [
			'Ada Lovelace',
			'ada@example.com',
			'full-access',
			'status-active',
			'Editors',
		]) {
			expect(within(cards).getByText(text)).toBeTruthy();
		}
	});

	test('a card opens the member by the global user id', () => {
		const open = show();

		fireEvent.click(screen.getByRole('link', { name: 'list-open-row' }));
		expect(open).toHaveBeenCalledWith('user-1');
	});

	test('has the Sort button', () => {
		show();

		expect(screen.getByRole('button', { name: 'list-sorted-by' })).toBeTruthy();
	});
});
