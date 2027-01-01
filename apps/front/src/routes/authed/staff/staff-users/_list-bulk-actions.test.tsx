/** @vitest-environment jsdom */
/**
 * #820 component suite for `StaffUsersListBulkActions` — the route-local
 * selection-toolbar component that wires the existing bulk staff-user
 * endpoints into the shared staff-users list.
 *
 * Covered here (the routing suite proves the page-level wiring; this suite
 * pins the component contract):
 *  - menu items render unconditionally (bulk-action-ux-conventions.md);
 *  - over-cap trigger is disabled with the max-count i18n title;
 *  - ineligible click → warning toast, no confirm dialog;
 *  - confirmed happy path: ids scoped to eligible rows, invalidate + clear +
 *    success toast;
 *  - partial-success toast when the API reports per-item failures;
 *  - failure toast fallback via displayLocalMutationFailure;
 *  - 401-shaped failure routes to onSessionExpired.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { VIEWERS } from '~/__tests__/support/staff-viewer';
import { toStaffRights } from '~/lib/permissions/use-staff-rights';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

const USER_A = '11111111-1111-1111-1111-111111111111';
const USER_B = '22222222-2222-2222-2222-222222222222';
const USER_C = '33333333-3333-3333-3333-333333333333';

type StaffUsersQueryModule = typeof import('~/lib/query/staff-users');
type MutationToastModule =
	typeof import('~/lib/mutation-feedback/mutation-toast');
type ToastMethods = MutationToastModule['toastLocalMutationResult'];

const mocks = vi.hoisted(() => ({
	viewer: 'full' as 'full' | 'limited' | 'readOnly' | 'suspendOnly',
	ownUserId: '99999999-9999-9999-9999-999999999999',
	bulkSuspend:
		vi.fn<
			ReturnType<
				StaffUsersQueryModule['useBulkSuspendStaffUsersMutation']
			>['mutateAsync']
		>(),
	bulkReactivate:
		vi.fn<
			ReturnType<
				StaffUsersQueryModule['useBulkReactivateStaffUsersMutation']
			>['mutateAsync']
		>(),
	bulkDelete:
		vi.fn<
			ReturnType<
				StaffUsersQueryModule['useBulkDeleteStaffUsersMutation']
			>['mutateAsync']
		>(),
	invalidateStaffUsers: vi
		.fn<StaffUsersQueryModule['invalidateStaffUsers']>()
		.mockResolvedValue(undefined),
	toastSuccess: vi.fn<ToastMethods['success']>(),
	toastWarning: vi.fn<ToastMethods['warning']>(),
	toastError: vi.fn<ToastMethods['error']>(),
	displayLocalMutationFailure: vi
		.fn<MutationToastModule['displayLocalMutationFailure']>()
		.mockResolvedValue(undefined),
	shouldLogoutForFailure: vi
		.fn<(error: unknown) => boolean>()
		.mockReturnValue(false),
}));

vi.mock('~/lib/query/staff-users', () => ({
	invalidateStaffUsers: mocks.invalidateStaffUsers,
	useBulkSuspendStaffUsersMutation: () => ({
		mutateAsync: mocks.bulkSuspend,
		isPending: false,
	}),
	useBulkReactivateStaffUsersMutation: () => ({
		mutateAsync: mocks.bulkReactivate,
		isPending: false,
	}),
	useBulkDeleteStaffUsersMutation: () => ({
		mutateAsync: mocks.bulkDelete,
		isPending: false,
	}),
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: mocks.displayLocalMutationFailure,
	toastLocalMutationResult: {
		success: mocks.toastSuccess,
		warning: mocks.toastWarning,
		error: mocks.toastError,
	},
}));

vi.mock('~/lib/query/auth', () => ({
	toCurrentUser: (data: { id: string } | undefined) => data ?? null,
	useCurrentUserQuery: () => ({ data: { id: mocks.ownUserId } }),
}));

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.shouldLogoutForFailure,
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => {
			const labels: TestLabelMap = {
				'more-actions': 'More actions',
				'bulk-actions': 'Bulk actions',
				'bulk-reactivate': 'Reactivate selected',
				'bulk-suspend': 'Suspend selected',
				'bulk-delete': 'Delete selected',
				suspend: 'Suspend',
				reactivate: 'Reactivate',
				delete: 'Delete',
				'bulk-suspend-staff-users-confirm':
					'Are you sure you want to suspend {{count}} staff members?',
				'bulk-reactivate-staff-users-confirm':
					'Are you sure you want to reactivate {{count}} staff members?',
				'bulk-delete-staff-users-confirm':
					'Are you sure you want to delete {{count}} staff members? This action cannot be easily undone.',
				'staff-user-bulk-suspend-success':
					'Successfully suspended {{count}} staff members.',
				'staff-user-bulk-reactivate-success':
					'Successfully reactivated {{count}} staff members.',
				'staff-user-bulk-delete-success':
					'Successfully deleted {{count}} staff members.',
				'staff-user-bulk-suspend-partial-success':
					'Suspended {{succeeded}} staff members, {{failed}} failed.',
				'staff-user-bulk-reactivate-partial-success':
					'Reactivated {{succeeded}} staff members, {{failed}} failed.',
				'staff-user-bulk-delete-partial-success':
					'Deleted {{succeeded}} staff members, {{failed}} failed.',
				'staff-user-bulk-suspend-failure':
					'Failed to suspend selected staff members.',
				'staff-user-bulk-reactivate-failure':
					'Failed to reactivate selected staff members.',
				'staff-user-bulk-delete-failure':
					'Failed to delete selected staff members.',
				'bulk-suspend-disabled-no-active-users':
					'No active staff members in the selection.',
				'bulk-reactivate-disabled-no-suspended-users':
					'No suspended staff members in the selection.',
				'bulk-delete-disabled-until-all-suspended':
					'Only suspended staff members can be deleted. Clear active users from the selection first.',
				'bulk-action-max-count-exceeded':
					'Reduce your selection to at most {{max}} items ({{count}} selected).',
				'cannot-act-on-yourself': 'You cannot do this to your own account',
				'bulk-own-account-only': 'You cannot do this to your own account',
				'bulk-failure-line': '{{names}}: {{reason}}',
				'bulk-suspend-nobody-eligible': 'No one can be suspended.',
				'bulk-own-account-left-out': 'Your own account is left out.',
				'bulk-skipped-user-not-active':
					'{{count}} staff member who is not active will be skipped.',
				'bulk-no-access-nobody':
					'Your access does not allow this on anyone in this selection.',
				'bulk-skipped-user-no-access':
					'{{count}} staff member your access does not cover will be skipped.',
				'bulk-action-rows-may-leave-filter':
					'Some rows may no longer appear in the filtered view.',
			};

			return (labels[key] ?? key).replace(
				/\{\{(\w+)\}\}/g,
				(_, name: string) => {
					const value = options?.[name];
					if (
						typeof value === 'string' ||
						typeof value === 'number' ||
						typeof value === 'boolean'
					) {
						return String(value);
					}
					return '';
				},
			);
		},
		i18n: { language: 'en' },
	}),
}));

import type { StaffUserRow } from '~/lib/query/staff-users';
import { buildRowSelection } from '~/test-helpers/build-row-selection';

import type { UserStatus } from '@org/client-ts/models/index';

import { StaffUsersListBulkActions } from './_list-bulk-actions';

const row = (
	id: string,
	status: UserStatus | null,
	displayName = `User ${id.slice(0, 4)}`,
): StaffUserRow => ({
	id,
	email: `${id.slice(0, 4)}@example.com`,
	firstName: displayName.split(' ')[0] ?? null,
	lastName: displayName.split(' ')[1] ?? null,
	avatarUrl: null,
	isFullAccess: false,
	canBeChanged: true,
	roles: [],
	status,
	displayName,
	openSessions: 0,
	lastSignInAt: null,
	invitedByName: null,
	createdAt: null,
});

const renderBulkActions = ({
	rows = [
		row(USER_A, 'Active'),
		row(USER_B, 'Suspended'),
		row(USER_C, 'Active'),
	],
	selectedIds = [USER_A],
	onSessionExpired = () => undefined,
}: {
	rows?: StaffUserRow[];
	selectedIds?: string[];
	onSessionExpired?: () => void;
} = {}) => {
	const view = render(
		createElement(
			QueryClientProvider,
			{ client: new QueryClient() },
			createElement(StaffUsersListBulkActions, {
				rows,
				selection: buildRowSelection(selectedIds),
				onSessionExpired,
				rights: toStaffRights(VIEWERS[mocks.viewer]),
			}),
		),
	);

	return view;
};

const openMenu = async () => {
	fireEvent.click(
		screen.getByRole('button', { name: 'Bulk actions', expanded: false }),
	);
	await waitFor(() =>
		expect(
			screen
				.getByRole('button', { name: 'Bulk actions' })
				.getAttribute('aria-expanded'),
		).toBe('true'),
	);
};

describe('#820 StaffUsersListBulkActions', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.viewer = 'full';
		mocks.bulkSuspend.mockResolvedValue({ succeededCount: 1, failedCount: 0 });
		mocks.bulkReactivate.mockResolvedValue({
			succeededCount: 1,
			failedCount: 0,
		});
		mocks.bulkDelete.mockResolvedValue({ succeededCount: 1, failedCount: 0 });
	});

	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
	});

	test('menu items render unconditionally regardless of eligibility (bulk-action-ux-conventions)', async () => {
		// Only an Active user is selected: Reactivate/Delete are ineligible but
		// must still render.
		renderBulkActions();

		await openMenu();

		expect(
			screen.getByRole('menuitem', { name: 'Reactivate selected' }),
		).toBeTruthy();
		expect(
			screen.getByRole('menuitem', { name: 'Suspend selected' }),
		).toBeTruthy();
		expect(
			screen.getByRole('menuitem', { name: 'Delete selected' }),
		).toBeTruthy();
		expect(mocks.toastWarning).not.toHaveBeenCalled();
	});

	test('over-cap selection disables the trigger with the max-count title', () => {
		const manyRows = Array.from({ length: 101 }, (_, index) =>
			row(`id-${index}`, 'Active'),
		);
		renderBulkActions({
			rows: manyRows,
			selectedIds: manyRows.map((r) => r.id),
		});

		// #1400: the visible "Bulk actions" text IS the accessible name; the
		// max-count reason rides on the title attribute (description, not name).
		const trigger = screen.getByRole('button', {
			name: 'Bulk actions',
		}) as HTMLButtonElement;
		expect(trigger.disabled).toBe(true);
		expect(trigger.textContent).toContain('Bulk actions');
		expect(trigger.getAttribute('title')).toBe(
			'Reduce your selection to at most 100 items (101 selected).',
		);
	});

	test('ineligible suspend click warns and never opens the confirm dialog', async () => {
		renderBulkActions({ selectedIds: [USER_B] }); // Suspended only

		await openMenu();
		fireEvent.click(screen.getByRole('menuitem', { name: 'Suspend selected' }));

		await waitFor(() =>
			expect(mocks.toastWarning).toHaveBeenCalledWith(
				'No active staff members in the selection.',
			),
		);
		expect(screen.queryByText(/Are you sure you want to suspend/)).toBeNull();
		expect(mocks.bulkSuspend).not.toHaveBeenCalled();
	});

	test('confirmed suspend scopes ids to eligible rows and clears selection after success', async () => {
		const clearSelection = vi.fn<() => void>();
		const selection = {
			...buildRowSelection([USER_A, USER_B]),
			clearSelection,
		};
		render(
			createElement(
				QueryClientProvider,
				{ client: new QueryClient() },
				createElement(StaffUsersListBulkActions, {
					rows: [row(USER_A, 'Active'), row(USER_B, 'Suspended')],
					selection,
					rights: toStaffRights(VIEWERS.full),
					onSessionExpired: () => undefined,
				}),
			),
		);

		await openMenu();
		fireEvent.click(screen.getByRole('menuitem', { name: 'Suspend selected' }));

		expect(
			await screen.findByText(
				'Are you sure you want to suspend 1 staff members? 1 staff member who is not active will be skipped.',
			),
		).toBeTruthy();
		expect(screen.getByRole('alertdialog').getAttribute('data-tone')).toBe(
			'danger',
		);
		fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));

		await waitFor(() =>
			expect(mocks.bulkSuspend).toHaveBeenCalledWith({ userIds: [USER_A] }),
		);
		await waitFor(() => expect(clearSelection).toHaveBeenCalledOnce());
		await waitFor(() =>
			expect(mocks.toastSuccess).toHaveBeenCalledWith(
				'Successfully suspended 1 staff members.',
				'Some rows may no longer appear in the filtered view.',
			),
		);
		await waitFor(() =>
			expect(mocks.invalidateStaffUsers).toHaveBeenCalledOnce(),
		);
	});

	test('partial failure raises the partial-success toast instead of plain success', async () => {
		mocks.bulkReactivate.mockResolvedValue({
			succeededCount: 1,
			failedCount: 2,
		});

		renderBulkActions({
			rows: [row(USER_A, 'Suspended'), row(USER_B, 'Suspended')],
			selectedIds: [USER_A, USER_B],
		});

		await openMenu();
		fireEvent.click(
			screen.getByRole('menuitem', { name: 'Reactivate selected' }),
		);
		expect(
			await screen.findByText(
				'Are you sure you want to reactivate 2 staff members?',
			),
		).toBeTruthy();
		expect(screen.getByRole('alertdialog').getAttribute('data-tone')).toBe(
			'primary',
		);
		fireEvent.click(screen.getByRole('button', { name: 'Reactivate' }));

		await waitFor(() =>
			expect(mocks.bulkReactivate).toHaveBeenCalledWith({
				userIds: [USER_A, USER_B],
			}),
		);
		await waitFor(() =>
			expect(mocks.toastError).toHaveBeenCalledWith(
				'Reactivated 1 staff members, 2 failed.',
				'Some rows may no longer appear in the filtered view.',
			),
		);
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});

	test('a refused person is named with the reason', async () => {
		mocks.bulkSuspend.mockResolvedValue({
			succeededCount: 1,
			failedCount: 1,
			failedItems: [{ userId: USER_C, errorEscaped: 'cannot-act-on-yourself' }],
		});
		renderBulkActions({ selectedIds: [USER_A, USER_C] });

		await openMenu();
		fireEvent.click(screen.getByRole('menuitem', { name: 'Suspend selected' }));
		fireEvent.click(await screen.findByRole('button', { name: 'Suspend' }));

		await waitFor(() =>
			expect(mocks.toastError).toHaveBeenCalledWith(
				'Suspended 1 staff members, 1 failed.',
				'User 3333: You cannot do this to your own account',
			),
		);
	});

	test('people refused for the same reason share one short line', async () => {
		const ids = Array.from({ length: 5 }, (_, index) => `id-${index}`);
		mocks.bulkSuspend.mockResolvedValue({
			succeededCount: 0,
			failedCount: 6,
			failedItems: [
				...ids.map((userId) => ({
					userId,
					errorEscaped: 'staff-user-already-suspended',
				})),
				{ userId: USER_C, errorEscaped: 'user-not-found' },
			],
		});
		renderBulkActions({
			rows: [
				...ids.map((id, index) => row(id, 'Active', `Person ${index}`)),
				row(USER_C, 'Active', 'Cleo Diaz'),
			],
			selectedIds: [...ids, USER_C],
		});

		await openMenu();
		fireEvent.click(screen.getByRole('menuitem', { name: 'Suspend selected' }));
		fireEvent.click(await screen.findByRole('button', { name: 'Suspend' }));

		await waitFor(() =>
			expect(mocks.toastError).toHaveBeenCalledWith(
				'Suspended 0 staff members, 6 failed.',
				'Person 0, Person 1, Person 2, and bulk-failure-others: staff-user-already-suspended\nCleo Diaz: user-not-found',
			),
		);
	});

	describe('own account', () => {
		beforeEach(() => {
			mocks.ownUserId = USER_A;
		});

		afterEach(() => {
			mocks.ownUserId = '99999999-9999-9999-9999-999999999999';
		});

		test('is left out of a bulk suspend, and the dialog says so', async () => {
			renderBulkActions({ selectedIds: [USER_A, USER_C] });

			await openMenu();
			fireEvent.click(
				screen.getByRole('menuitem', { name: 'Suspend selected' }),
			);
			expect(
				await screen.findByText(
					'Are you sure you want to suspend 1 staff members? Your own account is left out.',
				),
			).toBeTruthy();
			fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));

			await waitFor(() =>
				expect(mocks.bulkSuspend).toHaveBeenCalledWith({ userIds: [USER_C] }),
			);
		});

		test('selected with suspended people, suspend says that no one is eligible', async () => {
			renderBulkActions({ selectedIds: [USER_A, USER_B] });

			await openMenu();
			fireEvent.click(
				screen.getByRole('menuitem', { name: 'Suspend selected' }),
			);

			await waitFor(() =>
				expect(mocks.toastWarning).toHaveBeenCalledWith(
					'No one can be suspended.',
				),
			);
			expect(screen.queryByRole('alertdialog')).toBeNull();
		});

		test.each(['Suspend selected', 'Delete selected'])(
			'selected alone, « %s » says why and opens nothing',
			async (name) => {
				renderBulkActions({ selectedIds: [USER_A] });

				await openMenu();
				fireEvent.click(screen.getByRole('menuitem', { name }));

				await waitFor(() =>
					expect(mocks.toastWarning).toHaveBeenCalledWith(
						'You cannot do this to your own account',
					),
				);
				expect(screen.queryByRole('alertdialog')).toBeNull();
			},
		);
	});

	test('mutation rejection surfaces a transparent local failure message', async () => {
		mocks.bulkSuspend.mockRejectedValue(new Error('boom'));

		renderBulkActions({ selectedIds: [USER_A] });

		await openMenu();
		fireEvent.click(screen.getByRole('menuitem', { name: 'Suspend selected' }));
		expect(await screen.findByText(/suspend 1 staff member/)).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));

		await waitFor(() =>
			expect(mocks.displayLocalMutationFailure).toHaveBeenCalledWith(
				expect.anything(),
				'Failed to suspend selected staff members.',
			),
		);
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});

	// #1814: the fully-failed edge WITHOUT per-item reasons (succeededCount: 0,
	// no failedItems) exercises the `succeededCount > 0` guard directly — the
	// second arg to the error toast must be undefined, NOT the filter-leave
	// warning. The older partial-failure test above uses succeededCount: 1, so
	// the guard is true and never evaluated at zero.
	// #1811: the expected behavior here (failure count with no cause) is
	// tracked separately; this test covers the CURRENT behavior only.
	test('a fully-failed suspend without per-item reasons suppresses the filter-leave warning', async () => {
		mocks.bulkSuspend.mockResolvedValue({
			succeededCount: 0,
			failedCount: 1,
		});

		renderBulkActions({ selectedIds: [USER_A] });

		await openMenu();
		fireEvent.click(screen.getByRole('menuitem', { name: 'Suspend selected' }));
		expect(await screen.findByText(/suspend 1 staff member/)).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));

		await waitFor(() =>
			expect(mocks.bulkSuspend).toHaveBeenCalledWith({ userIds: [USER_A] }),
		);
		await waitFor(() => expect(mocks.toastError).toHaveBeenCalledOnce());
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
		// succeededCount === 0: the filter-leave warning is suppressed.
		expect(mocks.toastError.mock.calls[0]?.[0]).toBe(
			'Suspended 0 staff members, 1 failed.',
		);
		expect(mocks.toastError.mock.calls[0]?.[1]).toBeUndefined();
	});

	test('a 401-shaped failure routes to onSessionExpired instead of a toast', async () => {
		mocks.shouldLogoutForFailure.mockReturnValue(true);
		const onSessionExpired = vi.fn<() => void>();
		mocks.bulkSuspend.mockRejectedValue(new Error('unauthorized'));

		renderBulkActions({ selectedIds: [USER_A], onSessionExpired });

		await openMenu();
		fireEvent.click(screen.getByRole('menuitem', { name: 'Suspend selected' }));
		expect(await screen.findByText(/suspend 1 staff member/)).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));

		await waitFor(() => expect(onSessionExpired).toHaveBeenCalledOnce());
		expect(mocks.displayLocalMutationFailure).not.toHaveBeenCalled();
	});
});

describe('StaffUsersListBulkActions follows the viewer rights', () => {
	const fullAccessRow = {
		...row(USER_C, 'Active'),
		isFullAccess: true,
		canBeChanged: false,
	};

	beforeEach(() => {
		vi.clearAllMocks();
		mocks.bulkSuspend.mockResolvedValue({ succeededCount: 1, failedCount: 0 });
	});

	afterEach(() => {
		mocks.viewer = 'full';
		cleanup();
	});

	test('a viewer who only reads is offered no bulk action', () => {
		mocks.viewer = 'readOnly';
		renderBulkActions();

		expect(screen.queryByRole('button', { name: 'Bulk actions' })).toBeNull();
	});

	test('only the actions the viewer may ever do are in the menu', async () => {
		mocks.viewer = 'suspendOnly';
		renderBulkActions();

		await openMenu();

		expect(
			screen.getByRole('menuitem', { name: 'Suspend selected' }),
		).toBeTruthy();
		expect(
			screen.queryByRole('menuitem', { name: 'Delete selected' }),
		).toBeNull();
		expect(
			screen.queryByRole('menuitem', { name: 'Reactivate selected' }),
		).toBeNull();
	});

	test('a mixed selection says how many are left out and acts on the others only', async () => {
		mocks.viewer = 'limited';
		renderBulkActions({
			rows: [row(USER_A, 'Active'), row(USER_B, 'Active'), fullAccessRow],
			selectedIds: [USER_A, USER_B, USER_C],
		});

		await openMenu();
		fireEvent.click(screen.getByRole('menuitem', { name: 'Suspend selected' }));

		await screen.findByText(/Are you sure you want to suspend 2 staff members/);
		expect(
			screen.getByText(
				/1 staff member your access does not cover will be skipped/,
			),
		).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));

		await waitFor(() =>
			expect(mocks.bulkSuspend).toHaveBeenCalledWith({
				userIds: [USER_A, USER_B],
			}),
		);
	});

	test('a selection nobody of which the viewer may change says so and opens nothing', async () => {
		mocks.viewer = 'limited';
		renderBulkActions({ rows: [fullAccessRow], selectedIds: [USER_C] });

		await openMenu();
		fireEvent.click(screen.getByRole('menuitem', { name: 'Suspend selected' }));

		await waitFor(() =>
			expect(mocks.toastWarning).toHaveBeenCalledWith(
				'Your access does not allow this on anyone in this selection.',
			),
		);
		expect(screen.queryByText(/Are you sure you want to suspend/)).toBeNull();
	});

	test('a viewer with full access is offered every row', async () => {
		renderBulkActions({
			rows: [{ ...fullAccessRow, canBeChanged: true }],
			selectedIds: [USER_C],
		});

		await openMenu();
		fireEvent.click(screen.getByRole('menuitem', { name: 'Suspend selected' }));

		await screen.findByText(/Are you sure you want to suspend 1 staff members/);
		expect(screen.queryByText(/your access does not cover/)).toBeNull();
	});
});
