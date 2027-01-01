import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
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
	canManage: true,
	rows: [] as unknown[],
	unassign: vi.fn<(variables: unknown) => Promise<void>>(),
}));

vi.mock('@tanstack/react-router', () => ({
	useRouter: () => routerEvents,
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
	toStaffTenantRoleMemberRows: () => mocks.rows,
	useUnassignStaffTenantRoleUserMutation: () => ({
		mutateAsync: mocks.unassign,
		isPending: false,
	}),
}));
vi.mock('./$roleId/_assign-permission', () => ({
	useCanAssignTenantRoleMembers: () => mocks.canManage,
}));

import { routerEvents } from '~/__tests__/support/router-events';

import { RoleMembersTab } from './_role-members-tab';

beforeEach(() => {
	mocks.query = buildQueryResult({ data: { users: MEMBERS, count: 1 } });
	mocks.canManage = true;
	mocks.rows = MEMBERS;
	mocks.unassign.mockResolvedValue(undefined);
	stubWindowWidth(390);
});
afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

const show = (onOpenMember = vi.fn<(userId: string) => void>()) => {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<RoleMembersTab
				tenantId="tenant-1"
				roleId="role-1"
				memberCount={1}
				isFullAccessRole={false}
				onSessionExpired={() => undefined}
				onOpenMember={onOpenMember}
			/>
		</QueryClientProvider>,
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

		expect(screen.getByRole('button', { name: 'list-sort' })).toBeTruthy();
	});
});

describe('removing a member from the role', () => {
	test('asks first, then takes the role away by membership id', async () => {
		show();

		fireEvent.click(screen.getByRole('button', { name: 'actions-for' }));
		fireEvent.click(await screen.findByText('role-member-remove'));
		const dialog = await screen.findByRole('alertdialog');
		expect(mocks.unassign).not.toHaveBeenCalled();
		fireEvent.click(
			within(dialog).getByRole('button', { name: 'role-member-remove' }),
		);

		await waitFor(() =>
			expect(mocks.unassign).toHaveBeenCalledWith({
				tenantId: 'tenant-1',
				roleId: 'role-1',
				userAccountId: 'account-1',
			}),
		);
	});

	test('offers nothing without the right to change the role members', () => {
		mocks.canManage = false;
		show();

		expect(screen.queryByRole('button', { name: 'actions-for' })).toBeNull();
	});

	test('has no add button of its own: adding is the page header panel', () => {
		show();

		expect(screen.queryByRole('button', { name: 'assign-members' })).toBeNull();
	});
});

describe('the empty list', () => {
	test('names the real button, for those who may add', () => {
		mocks.rows = [];
		show();

		expect(screen.getByText('role-members-empty-description')).toBeTruthy();
	});

	test('says nothing about a button to someone who cannot add', () => {
		mocks.rows = [];
		mocks.canManage = false;
		show();

		expect(screen.queryByText('role-members-empty-description')).toBeNull();
		expect(screen.getByText('role-members-empty-title')).toBeTruthy();
	});
});
