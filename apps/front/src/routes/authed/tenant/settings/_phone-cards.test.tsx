/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { widenOptions } from '~/__tests__/support/preload-harness';
import { DataTablePhoneCards } from '~/components/table/data-table-phone-cards';
import type { SocialAccountRow } from '~/lib/query/social-accounts';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';
import type { StaffTenantRoleRow } from '~/lib/query/staff-tenant-roles';
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';
import type { useTenantProjectsQuery } from '~/lib/query/tenant-projects';

import { makeAccountPhoneCard } from './_integrations-phone-card';
import { makeInvitationCard, makeMemberCard } from './_members-phone-cards';
import { makeRolePhoneCard } from './_roles-phone-card';

vi.mock('./_aggregator-account-recovery', () => ({
	AggregatedFailureCause: ({ row }: { row: { lastError: string | null } }) =>
		row.lastError ? <p>{`cause ${row.lastError}`}</p> : null,
	ResyncAccountItem: () => null,
}));
vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

const t = (key: string) => key;
const role = {
	id: 'r1',
	name: 'Editor',
	isDefault: false,
	isFullAccess: false,
};
const menu =
	(label: string): ((row: { id: string }) => ReactNode) =>
	() => <button type="button">{label}</button>;

describe('settings member phone card', () => {
	const member: StaffTenantUserRow = {
		id: 'u1',
		userAccountId: 'a1',
		firstName: 'Ada',
		lastName: 'Lovelace',
		email: 'ada@example.com',
		isFullAccess: true,
		canBeChanged: true,
		canBeEdited: true,
		roles: ['Editor'],
		roleItems: [role, { ...role, id: 'r2', name: 'Approver' }],
		status: 'Active',
		avatarUrl: null,
		displayName: 'Ada Lovelace',
	};

	test('shows the name, e-mail, status, every role, the access and the menu', () => {
		render(
			<DataTablePhoneCards
				testId="t"
				rows={[member]}
				card={makeMemberCard(t, menu('member menu'))}
			/>,
		);

		expect(screen.getByText('Ada Lovelace')).toBeTruthy();
		expect(screen.getByText('ada@example.com')).toBeTruthy();
		expect(screen.getByText('common:status-active')).toBeTruthy();
		expect(screen.getByText('common:list-roles')).toBeTruthy();
		expect(screen.getByText('Editor')).toBeTruthy();
		expect(screen.getByText('Approver')).toBeTruthy();
		expect(screen.getByText('common:access')).toBeTruthy();
		expect(screen.getByText('common:full-access')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'member menu' })).toBeTruthy();
	});

	test('has no menu when the user may not act', () => {
		render(
			<DataTablePhoneCards
				testId="t"
				rows={[member]}
				card={makeMemberCard(t)}
			/>,
		);

		expect(screen.queryByRole('button')).toBeNull();
	});
});

describe('settings invitation phone card', () => {
	const invitation: StaffTenantInvitationRow = {
		id: 'i1',
		email: 'new@example.com',
		status: 'Pending',
		scope: 'tenant',
		roleName: 'Editor',
		roles: [role, { ...role, id: 'r2', name: 'Approver' }],
		roleNames: ['Editor', 'Approver'],
		invitedByName: 'Grace Hopper',
		acceptedAt: null,
		createdAt: null,
		expiresAt: new Date('2099-01-01T00:00:00Z'),
	};

	test('shows the address, who sent it, the status, every role and the menu', () => {
		render(
			<DataTablePhoneCards
				testId="t"
				rows={[invitation]}
				card={makeInvitationCard(t, menu('invitation menu'))}
			/>,
		);

		expect(screen.getByText('new@example.com')).toBeTruthy();
		expect(screen.getByText('Grace Hopper')).toBeTruthy();
		expect(screen.getByText('common:dashboard-expires-in-days')).toBeTruthy();
		expect(screen.getByText('Editor')).toBeTruthy();
		expect(screen.getByText('Approver')).toBeTruthy();
		expect(
			screen.getByRole('button', { name: 'invitation menu' }),
		).toBeTruthy();
	});
});

describe('settings role phone card', () => {
	const row: StaffTenantRoleRow = {
		id: 'r1',
		name: 'Editor',
		description: 'Writes posts',
		isDefault: false,
		isFullAccess: false,
		userAccountCount: 4,
		permissionsCount: 12,
	};

	const show = (selectedRoleId?: string) => {
		const onOpen = vi.fn<(id: string) => void>();
		render(
			<DataTablePhoneCards
				testId="t"
				rows={[row]}
				card={makeRolePhoneCard({ t, selectedRoleId, onOpen })}
			/>,
		);
		return onOpen;
	};

	test('shows the name, description, access, member and permission counts', () => {
		show();

		expect(screen.getByText('Editor')).toBeTruthy();
		expect(screen.getByText('Writes posts')).toBeTruthy();
		expect(screen.getByText('common:custom')).toBeTruthy();
		expect(screen.getByText('common:members')).toBeTruthy();
		expect(screen.getByText('4')).toBeTruthy();
		expect(screen.getByText('common:permissions')).toBeTruthy();
		expect(screen.getByText('12')).toBeTruthy();
	});

	test('the card opens the role, and the open role is marked', () => {
		const onOpen = show('r1');

		const link = screen.getByRole('link', { name: 'common:list-open-row' });
		expect(link.getAttribute('aria-current')).toBe('true');
		fireEvent.click(link);
		expect(onOpen).toHaveBeenCalledWith('r1');
	});

	test('another role is not marked', () => {
		show('other');

		expect(
			screen
				.getByRole('link', { name: 'common:list-open-row' })
				.getAttribute('aria-current'),
		).toBeNull();
	});
});

describe('connected account phone card', () => {
	const account: SocialAccountRow = {
		id: 's1',
		provider: 'mastodon',
		displayHandle: '@ada.example',
		statusWire: 'active',
		tone: 'success',
		statusLabelKey: 'settings:status-active',
		lastSuccessAt: new Date('2026-05-03T10:00:00Z'),
		projectIds: [],
		defaultVisibility: 'public',
		deliveryRoute: 'native',
		aggregatorKind: null,
		aggregatorAccountId: null,
		failureReason: null,
		lastError: 'The provider refused the login',
	};
	const context = {
		t,
		disabledProviders: new Set<string>(),
		tenantId: 'tenant-1',
		onReconnect: vi.fn<() => void>(),
		onVisibility: vi.fn<() => void>(),
		onDisconnect: vi.fn<() => void>(),
	};
	const show = (canManage: boolean) =>
		render(
			<DataTablePhoneCards
				testId="t"
				rows={[account]}
				card={makeAccountPhoneCard({
					...context,
					locale: 'en',
					canManage,
					query: widenOptions<ReturnType<typeof useTenantProjectsQuery>>({
						data: undefined,
					}),
				})}
			/>,
		);

	test('shows the handle, status and every labelled column, with the menu', () => {
		show(true);

		expect(screen.getByText('@ada.example')).toBeTruthy();
		expect(screen.getByText('settings:status-active')).toBeTruthy();
		expect(screen.getByText('settings:col-provider')).toBeTruthy();
		expect(screen.getByText('settings:provider-mastodon')).toBeTruthy();
		expect(screen.getByText('settings:col-visibility')).toBeTruthy();
		expect(screen.getByText('settings:visibility-public')).toBeTruthy();
		expect(screen.getByText('settings:col-last-success')).toBeTruthy();
		expect(screen.getByText(/2026/)).toBeTruthy();
		// The sentence carries its own « Visible in »: no label above it.
		expect(screen.queryByText('settings:col-visible-in')).toBeNull();
		expect(screen.getByText('visible-in-all-projects')).toBeTruthy();
		expect(
			screen.getByText('cause The provider refused the login'),
		).toBeTruthy();
		expect(
			screen.getByRole('button', { name: 'common:actions-for' }),
		).toBeTruthy();
	});

	test('has no menu without the manage permission', () => {
		show(false);

		expect(screen.queryByRole('button')).toBeNull();
	});
});
