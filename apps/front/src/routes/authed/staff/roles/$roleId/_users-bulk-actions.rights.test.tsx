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
import { useEffect } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { useRowSelection } from '~/components/table/use-row-selection';
import type { StaffRoleUserRow } from '~/lib/query/staff-role-users';

import { RoleUsersListBulkActions } from './_users-bulk-actions';

const mocks = vi.hoisted(() => ({
	unassign: vi.fn<
		(input: { roleId: string; userIds: string[] }) => Promise<{
			succeededCount: number;
			failedCount: number;
			failedItems: [];
		}>
	>(),
	warning: vi.fn<(message: string) => void>(),
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: { count?: number }) =>
			options?.count === undefined ? key : `${key}:${options.count}`,
	}),
}));
vi.mock('~/lib/query/staff-roles', () => ({
	invalidateStaffRoles: vi.fn<() => Promise<void>>(),
}));
vi.mock('~/lib/query/staff-role-users', () => ({
	useBulkUnassignStaffRoleUsersMutation: () => ({
		mutateAsync: mocks.unassign,
		isPending: false,
	}),
}));
vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: vi.fn<() => Promise<void>>(),
	toastLocalMutationResult: {
		success: vi.fn<() => void>(),
		error: vi.fn<() => void>(),
		warning: mocks.warning,
	},
}));

const row = (id: string, canBeChanged: boolean): StaffRoleUserRow => ({
	id,
	email: `${id}@example.com`,
	firstName: id,
	lastName: null,
	avatarUrl: null,
	status: 'Active',
	canBeChanged,
});

const SelectAll = ({ rows }: { rows: StaffRoleUserRow[] }) => {
	const selection = useRowSelection(rows.map((r) => r.id));
	const { onSelectionChange } = selection;
	useEffect(() => {
		onSelectionChange(new Set(rows.map((r) => r.id)));
	}, [onSelectionChange, rows]);

	return (
		<RoleUsersListBulkActions
			roleId="role-1"
			rows={rows}
			selection={selection}
			onSessionExpired={() => undefined}
		/>
	);
};

const renderBar = (rows: StaffRoleUserRow[]) =>
	render(
		<QueryClientProvider client={new QueryClient()}>
			<SelectAll rows={rows} />
		</QueryClientProvider>,
	);

const openUnassign = async () => {
	fireEvent.click(screen.getByRole('button', { name: /more-actions/ }));
	fireEvent.click(
		await screen.findByRole('menuitem', { name: /bulk-unassign/ }),
	);
};

describe('RoleUsersListBulkActions follows the answer per person', () => {
	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
	});

	test('counts and sends only the people the API says the viewer may change', async () => {
		mocks.unassign.mockResolvedValue({
			succeededCount: 1,
			failedCount: 0,
			failedItems: [],
		});
		renderBar([row('a', true), row('b', false)]);

		await openUnassign();

		expect(
			await screen.findByText(
				'bulk-unassign-staff-role-users-confirm:1 bulk-skipped-person-no-access:1',
			),
		).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'unassign' }));
		await waitFor(() =>
			expect(mocks.unassign).toHaveBeenCalledWith({
				roleId: 'role-1',
				userIds: ['a'],
			}),
		);
	});

	test('says so and sends nothing when nobody in the selection may be changed', async () => {
		renderBar([row('b', false)]);

		await openUnassign();

		expect(mocks.warning).toHaveBeenCalledWith('bulk-no-access-nobody');
		expect(mocks.unassign).not.toHaveBeenCalled();
	});
});
