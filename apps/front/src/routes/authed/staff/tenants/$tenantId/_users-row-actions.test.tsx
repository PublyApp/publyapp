/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';

import { TenantUserRowActions } from './_users-row-actions';

vi.mock('@tanstack/react-router', () => ({
	Link: ({ children }: { children: ReactNode }) => <a href="/x">{children}</a>,
}));

const viewer = vi.hoisted(() => ({
	current:
		'full' as keyof typeof import('~/__tests__/support/staff-viewer').VIEWERS,
}));

vi.mock('~/lib/permissions/use-staff-rights', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/permissions/use-staff-rights')>();
	const { VIEWERS } = await import('~/__tests__/support/staff-viewer');
	return {
		...actual,
		useStaffRights: () => actual.toStaffRights(VIEWERS[viewer.current]),
	};
});

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => key,
	}),
}));

vi.mock('~/lib/query/staff-tenant-users', () => {
	const idle = () => ({
		isPending: false,
		mutateAsync: vi.fn<() => Promise<void>>(),
	});
	return {
		useSuspendStaffTenantUserMutation: idle,
		useReactivateStaffTenantUserMutation: idle,
		useRemoveStaffTenantUserMutation: idle,
	};
});

const rowWith = (status: StaffTenantUserRow['status']): StaffTenantUserRow => ({
	id: 'user-1',
	userAccountId: 'account-1',
	firstName: 'Ada',
	lastName: 'Lovelace',
	email: 'ada@example.test',
	isFullAccess: false,
	canBeChanged: true,
	canBeEdited: true,
	roles: [],
	roleItems: [],
	status,
	avatarUrl: null,
	displayName: 'Ada Lovelace',
});

const renderActions = (user: StaffTenantUserRow) =>
	render(
		<QueryClientProvider client={new QueryClient()}>
			<TenantUserRowActions
				tenantId="tenant-1"
				user={user}
				onSessionExpired={() => undefined}
			/>
		</QueryClientProvider>,
	);

const openDialogFor = async (
	status: StaffTenantUserRow['status'],
	menuItem: string,
) => {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<TenantUserRowActions
				tenantId="tenant-1"
				user={rowWith(status)}
				onSessionExpired={() => undefined}
			/>
		</QueryClientProvider>,
	);
	fireEvent.click(screen.getByTestId('staff-tenant-user-actions-user-1'));
	fireEvent.click(await screen.findByRole('menuitem', { name: menuItem }));
	return screen.findByRole('alertdialog');
};

describe('TenantUserRowActions confirm tone', () => {
	afterEach(() => {
		cleanup();
		viewer.current = 'full';
	});

	test('reactivate confirms in the primary tone', async () => {
		const dialog = await openDialogFor('Suspended', 'reactivate');
		await waitFor(() =>
			expect(dialog.getAttribute('data-tone')).toBe('primary'),
		);
	});

	test.each([
		['Active', 'suspend'],
		['Active', 'remove-user-from-tenant'],
	] as const)('%s user: %s confirms in the red tone', async (status, item) => {
		const dialog = await openDialogFor(status, item);
		expect(dialog.getAttribute('data-tone')).toBe('danger');
	});
});

describe('TenantUserRowActions follows the viewer rights', () => {
	afterEach(() => {
		cleanup();
		viewer.current = 'full';
	});

	const menuItems = async (user: StaffTenantUserRow) => {
		renderActions(user);
		fireEvent.click(screen.getByTestId('staff-tenant-user-actions-user-1'));
		const menu = await screen.findByRole('menu');
		// The router Link is stubbed as a plain anchor.
		return Array.from(menu.querySelectorAll('a, [role="menuitem"]')).map(
			(item) => item.textContent,
		);
	};

	test('a viewer who may do everything gets every entry', async () => {
		expect(await menuItems(rowWith('Active'))).toEqual([
			'view-details',
			'edit',
			'suspend',
			'remove-user-from-tenant',
		]);
	});

	test('a read-only viewer keeps only the view entry', async () => {
		viewer.current = 'readOnly';
		expect(await menuItems(rowWith('Active'))).toEqual(['view-details']);
	});

	test('a member the API says the viewer may not change keeps view and edit only', async () => {
		expect(
			await menuItems({ ...rowWith('Active'), canBeChanged: false }),
		).toEqual(['view-details', 'edit']);
	});

	test('a person with a staff account is not offered the edit entry', async () => {
		expect(
			await menuItems({ ...rowWith('Active'), canBeEdited: false }),
		).toEqual(['view-details', 'suspend', 'remove-user-from-tenant']);
	});
});
