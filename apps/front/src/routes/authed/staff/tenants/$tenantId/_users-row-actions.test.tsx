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
	roles: [],
	roleItems: [],
	status,
	avatarUrl: null,
	displayName: 'Ada Lovelace',
});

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
	afterEach(cleanup);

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
