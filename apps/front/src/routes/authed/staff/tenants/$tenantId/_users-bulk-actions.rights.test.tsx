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
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';

import { TenantUserBulkActions } from './_users-bulk-actions';

const mocks = vi.hoisted(() => ({
	remove: vi.fn<
		(input: { tenantId: string; userIds: string[] }) => Promise<{
			succeededCount: number;
			failedCount: number;
		}>
	>(),
	warning: vi.fn<(message: string) => void>(),
	success: vi.fn<() => void>(),
	refresh: vi.fn<() => Promise<void>>(),
	viewer:
		'full' as keyof typeof import('~/__tests__/support/staff-viewer').VIEWERS,
}));

vi.mock('~/lib/permissions/use-staff-rights', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/permissions/use-staff-rights')>();
	const { VIEWERS } = await import('~/__tests__/support/staff-viewer');
	return {
		...actual,
		useStaffRights: () => actual.toStaffRights(VIEWERS[mocks.viewer]),
	};
});
vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: { count?: number }) =>
			options?.count === undefined ? key : `${key}:${options.count}`,
		i18n: { language: 'en' },
	}),
}));
vi.mock('~/lib/query/staff-tenants', () => ({
	invalidateAllStaffTenantScopes: mocks.refresh,
}));
vi.mock('~/lib/query/staff-tenant-users', () => ({
	toStaffTenantUserBulkActionSummary: () => ({
		succeededCount: 1,
		failedCount: 0,
	}),
	useBulkRemoveStaffTenantUsersMutation: () => ({
		mutateAsync: mocks.remove,
		isPending: false,
	}),
	useExportStaffTenantUsersMutation: () => ({
		mutateAsync: vi.fn<() => Promise<undefined>>(),
		isPending: false,
	}),
}));
vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: vi.fn<() => Promise<void>>(),
	toastLocalMutationResult: {
		success: mocks.success,
		error: vi.fn<() => void>(),
		warning: mocks.warning,
	},
}));

const row = (id: string, canBeChanged: boolean): StaffTenantUserRow => ({
	id,
	userAccountId: `${id}-account`,
	firstName: id,
	lastName: null,
	email: `${id}@example.com`,
	isFullAccess: !canBeChanged,
	canBeChanged,
	canBeEdited: true,
	roles: [],
	roleItems: [],
	status: 'Active',
	avatarUrl: null,
	displayName: id,
});

const SelectAll = ({ rows }: { rows: StaffTenantUserRow[] }) => {
	const selection = useRowSelection(rows.map((r) => r.id));
	const { onSelectionChange } = selection;
	useEffect(() => {
		onSelectionChange(new Set(rows.map((r) => r.id)));
	}, [onSelectionChange, rows]);

	return (
		<TenantUserBulkActions
			tenantId="tenant-1"
			tenantCode="acme"
			rows={rows}
			selection={selection}
			onSessionExpired={() => undefined}
		/>
	);
};

const renderBar = (rows: StaffTenantUserRow[]) =>
	render(
		<QueryClientProvider client={new QueryClient()}>
			<SelectAll rows={rows} />
		</QueryClientProvider>,
	);

const openMenu = async () => {
	fireEvent.click(
		screen.getByRole('button', { name: /more-actions|bulk-actions/ }),
	);
	await screen.findByRole('menu');
};

describe('TenantUserBulkActions follows the viewer rights', () => {
	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
		mocks.viewer = 'full';
	});

	test('counts and sends only the members the API says the viewer may remove', async () => {
		mocks.remove.mockResolvedValue({ succeededCount: 1, failedCount: 0 });
		renderBar([row('a', true), row('b', false)]);

		await openMenu();
		fireEvent.click(
			screen.getByRole('menuitem', { name: 'remove-selected-from-tenant' }),
		);

		expect(
			await screen.findByText(
				'confirm-bulk-remove-tenant-users:1 bulk-skipped-member-no-access:1',
			),
		).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'remove' }));
		await waitFor(() =>
			expect(mocks.remove).toHaveBeenCalledWith({
				tenantId: 'tenant-1',
				userIds: ['a'],
			}),
		);
	});

	test('says so and sends nothing when nobody in the selection may be removed', async () => {
		renderBar([row('b', false)]);

		await openMenu();
		fireEvent.click(
			screen.getByRole('menuitem', { name: 'remove-selected-from-tenant' }),
		);

		expect(mocks.warning).toHaveBeenCalledWith('bulk-no-access-nobody');
		expect(mocks.remove).not.toHaveBeenCalled();
	});

	test('a read-only viewer is not offered the removal at all', async () => {
		mocks.viewer = 'readOnly';
		renderBar([row('a', true)]);

		await openMenu();

		expect(
			screen.queryByRole('menuitem', { name: 'remove-selected-from-tenant' }),
		).toBeNull();
		expect(
			screen.getByRole('menuitem', { name: 'export-selected-users' }),
		).toBeTruthy();
	});

	test('the outcome is shown without waiting for the lists to be read again', async () => {
		mocks.remove.mockResolvedValue({ succeededCount: 1, failedCount: 0 });
		mocks.refresh.mockReturnValue(new Promise<void>(() => undefined));
		renderBar([row('a', true)]);

		await openMenu();
		fireEvent.click(
			screen.getByRole('menuitem', { name: 'remove-selected-from-tenant' }),
		);
		fireEvent.click(await screen.findByRole('button', { name: 'remove' }));

		await waitFor(() => expect(mocks.success).toHaveBeenCalled());
		expect(mocks.refresh).toHaveBeenCalled();
	});

	test('a refused call reads the lists again', async () => {
		mocks.remove.mockRejectedValue(new Error('forbidden'));
		mocks.refresh.mockResolvedValue(undefined);
		renderBar([row('a', true)]);

		await openMenu();
		fireEvent.click(
			screen.getByRole('menuitem', { name: 'remove-selected-from-tenant' }),
		);
		fireEvent.click(await screen.findByRole('button', { name: 'remove' }));

		await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
		expect(mocks.success).not.toHaveBeenCalled();
	});
});
