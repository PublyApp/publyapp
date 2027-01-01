/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
	toStaffTenantUserRows,
	useBulkRemoveStaffTenantUsersMutation,
	useExportStaffTenantUsersMutation,
	useReactivateStaffTenantUserMutation,
	useRemoveStaffTenantUserMutation,
	useStaffTenantUsersQuery,
	useSuspendStaffTenantUserMutation,
} from '~/lib/query/staff-tenant-users';
import type {
	toStaffTenantDetails,
	useStaffTenantDetailsQuery,
} from '~/lib/query/staff-tenants';
import type { TestLabelMap } from '~/lib/testing/test-label-map';
import { chooseBulkAction } from '~/test-helpers/choose-bulk-action';
import { stubHookResult } from '~/test-helpers/stub-hook-result';

type ToastFn = (message: string) => void;
type NavigateFn = (options: Record<string, unknown>) => Promise<void>;
type FailureToastFn = (error: unknown, fallback?: string) => Promise<void>;

const mocks = vi.hoisted(() => ({
	// One router for every render: a new one would drop a pending search write.
	router: {},
	viewer:
		'full' as keyof typeof import('~/__tests__/support/staff-viewer').VIEWERS,
	search: {},
	navigate: vi.fn<NavigateFn>(),
	invalidateQueries: vi.fn<(filters: unknown) => Promise<void>>(),
	toStaffTenantDetails: vi.fn<typeof toStaffTenantDetails>(),
	useStaffTenantDetailsQuery: vi.fn<typeof useStaffTenantDetailsQuery>(),
	toStaffTenantUserRows: vi.fn<typeof toStaffTenantUserRows>(),
	useStaffTenantUsersQuery: vi.fn<typeof useStaffTenantUsersQuery>(),
	suspendMutation:
		vi.fn<
			ReturnType<typeof useSuspendStaffTenantUserMutation>['mutateAsync']
		>(),
	reactivateMutation:
		vi.fn<
			ReturnType<typeof useReactivateStaffTenantUserMutation>['mutateAsync']
		>(),
	removeMutation:
		vi.fn<ReturnType<typeof useRemoveStaffTenantUserMutation>['mutateAsync']>(),
	bulkRemoveMutation:
		vi.fn<
			ReturnType<typeof useBulkRemoveStaffTenantUsersMutation>['mutateAsync']
		>(),
	exportMutation:
		vi.fn<
			ReturnType<typeof useExportStaffTenantUsersMutation>['mutateAsync']
		>(),
	useSuspendStaffTenantUserMutation:
		vi.fn<typeof useSuspendStaffTenantUserMutation>(),
	useReactivateStaffTenantUserMutation:
		vi.fn<typeof useReactivateStaffTenantUserMutation>(),
	useRemoveStaffTenantUserMutation:
		vi.fn<typeof useRemoveStaffTenantUserMutation>(),
	useBulkRemoveStaffTenantUsersMutation:
		vi.fn<typeof useBulkRemoveStaffTenantUsersMutation>(),
	useExportStaffTenantUsersMutation:
		vi.fn<typeof useExportStaffTenantUsersMutation>(),
	downloadFile:
		vi.fn<
			(payload: { data: BlobPart; fileName: string; mimeType: string }) => void
		>(),
	displayLocalMutationFailure: vi
		.fn<FailureToastFn>()
		.mockResolvedValue(undefined),
	toastSuccess: vi.fn<ToastFn>(),
	toastError: vi.fn<ToastFn>(),
	invalidateAllStaffTenantScopes: vi
		.fn<() => Promise<void>>()
		.mockResolvedValue(undefined),
	inviteHostIsOpen: false,
	inviteHostOnOpenChange: (_isOpen: boolean) => {},
	inviteHostOnInvited: () => {},
	inviteHostOnDirtyChange: undefined as
		| undefined
		| ((isDirty: boolean) => void),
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

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: mocks.displayLocalMutationFailure,
	toastLocalMutationResult: {
		success: mocks.toastSuccess,
		error: mocks.toastError,
	},
}));

vi.mock('@tanstack/react-query', () => ({
	useQueryErrorResetBoundary: () => ({ reset: vi.fn<() => void>() }),
	useQueryClient: () => ({
		invalidateQueries: mocks.invalidateQueries,
	}),
}));

vi.mock('@tanstack/react-router', () => ({
	useRouter: () => mocks.router,
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useNavigate: () => mocks.navigate,
		useParams: () => ({
			tenantId: '11111111-1111-1111-1111-111111111111',
		}),
		useSearch: () => mocks.search,
	}),
	Link: ({
		children,
		to,
		params,
		...props
	}: {
		children: React.ReactNode;
		to: string;
		params?: Record<string, string>;
	}) => {
		let href = to;

		for (const [key, value] of Object.entries(params ?? {})) {
			href = href.replace(`$${key}`, value);
		}

		return (
			<a href={href} {...props}>
				{children}
			</a>
		);
	},
}));

const TRANSLATIONS: TestLabelMap = {
	'common:owner-chip-label': 'Owner',
	basics: 'Basics',
	roles: 'Roles',
	invitations: 'Invitations',
	users: 'Users',
	members: 'Members',
	'list-roles': 'Roles',
	status: 'Status',
	actions: 'Actions',
	'view-details': 'View details',
	edit: 'Edit',
	reactivate: 'Reactivate',
	suspend: 'Suspend',
	'remove-user-from-tenant': 'Remove from tenant',
	'all-statuses': 'All statuses',
	'all-roles': 'All roles',
	'full-access': 'Full access',
	'standard-access': 'No full access',
	'status-active': 'Active',
	'status-suspended': 'Suspended',
	'status-globally-suspended': 'Globally suspended',
	admin: 'Admin',
	user: 'User',
	'search-tenant-members': 'Search members by name or email…',
	'invite-people': 'Invite people',
	'tenant-users-tab-description': 'Everyone with access to this workspace.',
	clear: 'Clear',
	'suspend-tenant-user-description':
		'This user will lose access to this tenant. Are you sure you want to proceed?',
	'reactivate-tenant-user-description':
		'Access to this tenant will be restored. Are you sure you want to proceed?',
	'confirm-remove-user-from-tenant-details':
		'Are you sure you want to remove this user from this tenant? They will lose access to this tenant.',
	'tenant-users-empty-title': 'No members yet',
	'tenant-users-empty-description':
		'Invite people to give them access to this workspace.',
	'selected-count': '{{count}} selected',
	'clear-selection': 'Clear selection',
	'more-actions': 'More actions',
	'bulk-actions': 'Bulk actions',
	'bulk-action-max-count-exceeded':
		'Reduce your selection to at most {{max}} items ({{count}} selected).',
	'export-selected-users': 'Export selected users',
	'export-failed': 'Export failed',
	'export-completed-success': 'Export completed.',
	'remove-selected-from-tenant': 'Remove selected from tenant',
	'confirm-bulk-remove-tenant-users':
		'Are you sure you want to remove {{count}} selected users from this tenant?',
	remove: 'Remove',
	'tenant-user-bulk-remove-success':
		'Successfully removed {{count}} users from this tenant.',
	'tenant-user-bulk-remove-partial-success':
		'Removed {{succeeded}} users, {{failed}} failed.',
	'tenant-user-bulk-remove-failure':
		'Failed to remove selected users from this tenant.',
	'bulk-action-rows-may-leave-filter':
		'Some rows may no longer appear in the filtered view.',
	'actions-for': 'Actions for {{name}}',
	'tenant-users-table-aria-label': 'Tenant users',
	'error-500-code': '500 — Server Error',
	'tenant-details-error-title': 'Unable to load this tenant',
	'tenant-response-incomplete': 'The tenant response was incomplete.',
	close: 'Close',
	'unsaved-changes-dialog-title': 'Leave without saving?',
	'unsaved-changes-dialog-description':
		'You have unsaved changes that will be lost if you leave this page.',
	'leave-page': 'Leave page',
	'select-row-named': 'Select {{name}}',
	'select-all-rows': 'Select all rows',
	'page-n': 'Page {{page}}',
	'previous-page': 'Previous page',
	'next-page': 'Next page',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => {
			let text = TRANSLATIONS[key] ?? key;
			if (!options) {
				return text;
			}

			for (const [optionKey, value] of Object.entries(options)) {
				text = text.replaceAll(`{{${optionKey}}}`, String(value));
			}
			return text;
		},
		i18n: {
			language: 'en',
		},
	}),
}));

vi.mock('~/components/error-views/LogoutRedirect', () => ({
	LogoutRedirect: () => <div data-testid="logout-redirect">logout</div>,
}));

vi.mock('~/components/error-views/View403', () => ({
	View403: () => <div data-testid="forbidden-view">forbidden</div>,
}));

vi.mock('~/lib/query/staff-tenant-users', () => ({
	// The page passes this leaf to its stubbed query spec as an opaque
	// `options` reference, so an empty leaf is enough.
	staffTenantUsersApi: { list: {} },
	toStaffTenantUserRows: mocks.toStaffTenantUserRows,
	useStaffTenantUsersQuery: mocks.useStaffTenantUsersQuery,
	useSuspendStaffTenantUserMutation: mocks.useSuspendStaffTenantUserMutation,
	useReactivateStaffTenantUserMutation:
		mocks.useReactivateStaffTenantUserMutation,
	useRemoveStaffTenantUserMutation: mocks.useRemoveStaffTenantUserMutation,
	useBulkRemoveStaffTenantUsersMutation:
		mocks.useBulkRemoveStaffTenantUsersMutation,
	useExportStaffTenantUsersMutation: mocks.useExportStaffTenantUsersMutation,
	toStaffTenantUserBulkActionSummary: (result: {
		succeededCount?: number;
		failedCount?: number;
		failedItems?: unknown[];
	}) => ({
		succeededCount: result?.succeededCount ?? 0,
		failedCount: result?.failedCount ?? 0,
		failedItems: result?.failedItems ?? [],
	}),
}));

vi.mock('~/lib/query/staff-tenants', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-tenants')>();
	return {
		...actual,
		invalidateAllStaffTenantScopes: mocks.invalidateAllStaffTenantScopes,
		toStaffTenantDetails: mocks.toStaffTenantDetails,
		useStaffTenantDetailsQuery: mocks.useStaffTenantDetailsQuery,
	};
});

vi.mock('~/utils/download-file', () => ({
	downloadFile: mocks.downloadFile,
	formatExportDateStamp: () => '2026-07-12',
}));

// #1442: `@org/shared-ts/lib/should-logout-for-failure` is deliberately NOT mocked in this
// suite — every rejection below runs through the REAL failure helper (and its
// real `toApiFailure` classification), so the 401/logout path is exercised
// against production code instead of a stubbed predicate.

vi.mock('./_invite-user-drawer-host', () => ({
	InviteTenantUserDrawerHost: ({
		isOpen,
		onOpenChange,
		onInvited,
	}: {
		isOpen: boolean;
		onOpenChange: (isOpen: boolean) => void;
		onInvited?: () => void;
	}) => {
		mocks.inviteHostIsOpen = isOpen;
		mocks.inviteHostOnOpenChange = onOpenChange;
		mocks.inviteHostOnInvited = onInvited ?? (() => undefined);
		mocks.inviteHostOnDirtyChange = undefined;

		if (isOpen) {
			return <div data-testid="invite-drawer-open" />;
		}
		return null;
	},
}));

import {
	renderRouteComponent,
	routeComponent,
	routeValidateSearch,
} from '~/__tests__/support/render-route';
import { routerEvents } from '~/__tests__/support/router-events';

Object.assign(mocks.router, {
	...routerEvents,
	history: { location: { state: { __TSR_index: 0 } } },
	invalidate: vi.fn<() => Promise<void>>(),
});
import type { ColumnDef } from '~/components/table/column-type';
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';
import { buildQueryResult } from '~/test-helpers/build-query-result';

import { tenantUserAccessChipClassName } from './_tenant-details-shell';
import { makeTenantUserColumns } from './_users-columns';
import {
	parseTenantUserRoleFilter,
	parseTenantUserStatusFilter,
	Route,
} from './users';

const identityT = (key: string) => TRANSLATIONS[key] ?? key;

describe('staff tenant users route', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.search = {};
		mocks.inviteHostIsOpen = false;
		mocks.inviteHostOnOpenChange = vi.fn<(isOpen: boolean) => void>();
		mocks.inviteHostOnInvited = vi.fn<() => void>();
		mocks.inviteHostOnDirtyChange = undefined;
		mocks.invalidateQueries.mockResolvedValue(undefined);
		mocks.useSuspendStaffTenantUserMutation.mockReturnValue(
			stubHookResult<typeof useSuspendStaffTenantUserMutation>({
				mutateAsync: mocks.suspendMutation,
				isPending: false,
			}),
		);
		mocks.useReactivateStaffTenantUserMutation.mockReturnValue(
			stubHookResult<typeof useReactivateStaffTenantUserMutation>({
				mutateAsync: mocks.reactivateMutation,
				isPending: false,
			}),
		);
		mocks.useRemoveStaffTenantUserMutation.mockReturnValue(
			stubHookResult<typeof useRemoveStaffTenantUserMutation>({
				mutateAsync: mocks.removeMutation,
				isPending: false,
			}),
		);
		mocks.useBulkRemoveStaffTenantUsersMutation.mockReturnValue(
			stubHookResult<typeof useBulkRemoveStaffTenantUsersMutation>({
				mutateAsync: mocks.bulkRemoveMutation,
				isPending: false,
			}),
		);
		mocks.useExportStaffTenantUsersMutation.mockReturnValue(
			stubHookResult<typeof useExportStaffTenantUsersMutation>({
				mutateAsync: mocks.exportMutation,
				isPending: false,
			}),
		);
		mocks.toStaffTenantDetails.mockReturnValue({
			id: '11111111-1111-1111-1111-111111111111',
			name: 'Acme Corporation',
			code: 'ACME',
			status: 'Active',
			usersCount: 12,
			maxUsers: 50,
			ownersCount: 1,
			pendingInvitationsCount: 0,
			expiringSoonInvitationsCount: 0,
			rolesCount: 2,
			logoUrl: null,
			legalName: null,
			description: null,
			websiteUrl: null,
			billingEmail: null,
			supportEmail: null,
			defaultLocale: null,
			timezone: null,
			notes: null,
			lastActivityAt: null,
			createdAt: new Date('2026-07-01T09:00:00Z'),
			updatedAt: new Date('2026-07-02T10:00:00Z'),
		});
		mocks.useStaffTenantDetailsQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantDetailsQuery>(
				buildQueryResult({
					data: {
						tenantId: '11111111-1111-1111-1111-111111111111',
					},
				}),
			),
		);
		mocks.toStaffTenantUserRows.mockReturnValue([
			{
				id: 'user-1',
				userAccountId: 'account-1',
				displayName: 'Alex Johnson',
				email: 'alex@example.com',
				isFullAccess: true,
				canBeChanged: true,
				canBeEdited: true,
				roles: ['Owner'],
				roleItems: [
					{
						id: 'role-owner',
						name: 'Owner',
						isDefault: false,
						isFullAccess: true,
					},
				],
				status: 'Active',
				firstName: 'Alex',
				lastName: 'Johnson',
				avatarUrl: null,
			},
		]);
		mocks.useStaffTenantUsersQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantUsersQuery>(
				buildQueryResult({
					data: {
						data: [
							{
								id: 'user-1',
								firstName: 'Alex',
								lastName: 'Johnson',
								email: 'alex@example.com',
								isFullAccess: true,
								roles: ['Owner'],
								status: 'Active',
							},
						],
						nextCursor: null,
					},
				}),
			),
		);
	});

	afterEach(() => {
		cleanup();
	});

	test('renders the shared tenant shell with users active, the members title, and the default list query state', () => {
		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-tenant-users-page')).toBeTruthy();
		expect(screen.getByText('Acme Corporation')).toBeTruthy();
		expect(
			screen.getByRole('link', { name: /Alex Johnson/ }).getAttribute('href'),
		).toBe('/staff/tenants/11111111-1111-1111-1111-111111111111/users/user-1');
		expect(
			screen.getByRole('tab', { name: 'Users', selected: true }),
		).toBeTruthy();
		const title = screen.getByRole('heading', { name: /Members/ });
		expect(title).toBeTruthy();
		// The Users tab MAY show the honest usersCount field from tenant details.
		expect(title.textContent).toContain('12');
		expect(screen.getByText('Alex Johnson')).toBeTruthy();
		expect(screen.getByText('alex@example.com')).toBeTruthy();
		expect(screen.getByText('Owner')).toBeTruthy();
		expect(screen.getAllByText('Active').length).toBeGreaterThan(0);
		expect(
			screen.getByRole('tab', { name: 'Roles' }).getAttribute('href'),
		).toBe('/staff/tenants/11111111-1111-1111-1111-111111111111/roles');
		expect(screen.getByRole('button', { name: 'Invite people' })).toBeTruthy();
		expect(mocks.useStaffTenantUsersQuery).toHaveBeenCalledWith(
			{
				tenantId: '11111111-1111-1111-1111-111111111111',
				q: undefined,
				status: undefined,
				sortId: 'created_at',
				sortOrder: 'desc',
				cursor: undefined,
				size: 100,
			},
			{ enabled: true },
		);
	});

	test('sends the access filter to the API and shows the rows it returns, whatever their access', () => {
		mocks.search = { role: 'standard' };
		renderRouteComponent(Route);

		expect(mocks.useStaffTenantUsersQuery).toHaveBeenCalledWith(
			expect.objectContaining({ access: 'standard' }),
			{ enabled: true },
		);
		// The page is not narrowed again in the browser.
		expect(screen.getByText('Alex Johnson')).toBeTruthy();
	});

	test('changing the access filter returns to the first page', async () => {
		mocks.useStaffTenantUsersQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantUsersQuery>(
				buildQueryResult({
					data: {
						data: [
							{
								id: 'user-1',
								firstName: 'Alex',
								lastName: 'Johnson',
								email: 'alex@example.com',
								isFullAccess: true,
								roles: ['Owner'],
								status: 'Active',
							},
						],
						nextCursor: 'page-2',
					},
				}),
			),
		);
		const Component = routeComponent(Route);
		const renderResult = render(<Component />);

		fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
		expect(mocks.useStaffTenantUsersQuery).toHaveBeenLastCalledWith(
			expect.objectContaining({ cursor: 'page-2' }),
			{ enabled: true },
		);

		mocks.search = { role: 'full_access' };
		renderResult.rerender(<Component />);

		await waitFor(() =>
			expect(mocks.useStaffTenantUsersQuery).toHaveBeenLastCalledWith(
				expect.objectContaining({ access: 'full_access', cursor: undefined }),
				{ enabled: true },
			),
		);
	});

	test('invite people button navigates to open the invite drawer via search state', () => {
		renderRouteComponent(Route);

		fireEvent.click(screen.getByRole('button', { name: 'Invite people' }));

		expect(mocks.navigate).toHaveBeenCalledWith(
			expect.objectContaining({
				search: expect.objectContaining({ invite: 1 }),
			}),
		);
		// A push, so the phone's Back button closes the drawer.
		expect(mocks.navigate.mock.calls[0]?.[0]).not.toHaveProperty('replace');
	});

	test('renders the invite drawer open when the invite search param is set', () => {
		mocks.search = { invite: 1 };
		renderRouteComponent(Route);

		expect(screen.getByTestId('invite-drawer-open')).toBeTruthy();
	});

	test('closes the invite drawer from Users while preserving non-invite search state', () => {
		mocks.search = {
			invite: 1,
			q: 'alex',
			status: 'active',
			role: 'full_access',
		};
		renderRouteComponent(Route);

		mocks.navigate.mockClear();
		mocks.inviteHostOnOpenChange(false);

		const lastCall = mocks.navigate.mock.calls.at(-1)?.[0] as {
			search?: Record<string, string | 1 | undefined>;
		};

		expect(lastCall?.search).toEqual(
			expect.objectContaining({
				invite: undefined,
				q: 'alex',
				status: 'active',
				role: 'full_access',
			}),
		);
	});

	test('a debounced search commit does not close a drawer opened within the debounce window (F1, deterministic timers)', async () => {
		vi.useFakeTimers();
		try {
			const Component = routeComponent(Route);
			const renderResult = render(<Component />);

			fireEvent.change(screen.getByTestId('staff-tenant-users-table-search'), {
				target: { value: 'an' },
			});

			// Simulate opening the invite drawer within the 300ms debounce
			// window: the route re-renders with the new URL search state, same
			// as a real navigation would, before the debounced commit fires.
			mocks.search = { invite: 1 };
			renderResult.rerender(<Component />);

			// Deterministic (W6-FLAKE #827): step PAST the debounce instead of
			// a real-time sleep.
			await vi.advanceTimersByTimeAsync(301);

			const lastCall = mocks.navigate.mock.calls.at(-1)?.[0] as {
				search?: Record<string, unknown>;
			};
			expect(lastCall?.search).toMatchObject({ invite: 1, q: 'an' });
		} finally {
			vi.useRealTimers();
		}
	});

	test('a debounced search commit does not reopen a drawer closed within the debounce window (r3-F1, deterministic timers)', async () => {
		vi.useFakeTimers();
		try {
			mocks.search = { invite: 1 };
			const Component = routeComponent(Route);
			const renderResult = render(<Component />);

			fireEvent.change(screen.getByTestId('staff-tenant-users-table-search'), {
				target: { value: 'an' },
			});

			// Simulate closing the invite drawer within the 300ms debounce
			// window. canonicalized parsing stores explicit `invite: undefined`
			// so the re-rendered route search keeps the canonical key shape.
			mocks.search = {};
			renderResult.rerender(<Component />);

			// Deterministic (W6-FLAKE #827): see the F1 test above.
			await vi.advanceTimersByTimeAsync(301);

			const lastCall = mocks.navigate.mock.calls.at(-1)?.[0] as {
				search?: Record<string, unknown>;
			};
			expect(
				Object.prototype.hasOwnProperty.call(lastCall?.search, 'invite'),
			).toBe(true);
			expect(lastCall?.search?.invite).toBeUndefined();
			expect(lastCall?.search).toMatchObject({ q: 'an' });
		} finally {
			vi.useRealTimers();
		}
	});

	// tenants-r6-F2: entering selection mode must freeze the query that
	// defines the destructive bulk-action target set — a still-pending
	// search debounce or a still-clickable role/status filter can silently
	// change which rows a bulk action would hit right after selection.
	test('selecting a row while a search commit is pending cancels the pending debounce (tenants-r6-F2, deterministic timers)', async () => {
		vi.useFakeTimers();
		try {
			renderRouteComponent(Route);

			fireEvent.change(screen.getByTestId('staff-tenant-users-table-search'), {
				target: { value: 'an' },
			});
			fireEvent.click(screen.getByLabelText('Select Alex Johnson'));

			// Deterministic (W6-FLAKE #827): run out the debounce clock without
			// a real-time wait.
			await vi.advanceTimersByTimeAsync(301);

			expect(mocks.navigate).not.toHaveBeenCalledWith(
				expect.objectContaining({
					search: expect.objectContaining({ q: 'an' }),
				}),
			);
		} finally {
			vi.useRealTimers();
		}
	});

	test('disables the role and status filter triggers while a row is selected (tenants-r6-F2)', () => {
		renderRouteComponent(Route);

		fireEvent.click(screen.getByLabelText('Select Alex Johnson'));

		expect(
			(
				screen.getByTestId(
					'staff-tenant-users-role-filter-trigger',
				) as HTMLButtonElement
			).disabled,
		).toBe(true);
		expect(
			(
				screen.getByTestId(
					'staff-tenant-users-status-filter-trigger',
				) as HTMLButtonElement
			).disabled,
		).toBe(true);
	});

	test('renders default filter controls when handed an already-canonicalized search (URL-level proof: deep-link-canonicalization.test.tsx)', () => {
		const canonicalSearch = routeValidateSearch(Route)({
			status: 'bogus',
			role: 'bogus',
			invite: 'bogus',
		});

		expect(
			Object.prototype.hasOwnProperty.call(canonicalSearch, 'status'),
		).toBe(true);
		expect(Object.prototype.hasOwnProperty.call(canonicalSearch, 'role')).toBe(
			true,
		);
		expect(
			Object.prototype.hasOwnProperty.call(canonicalSearch, 'invite'),
		).toBe(true);
		expect(canonicalSearch).toMatchObject({
			status: undefined,
			role: undefined,
			invite: undefined,
		});

		mocks.search = canonicalSearch;
		renderRouteComponent(Route);

		expect(
			screen.getByTestId('staff-tenant-users-role-filter-trigger').textContent,
		).toContain('All roles');
		expect(
			screen.getByTestId('staff-tenant-users-status-filter-trigger')
				.textContent,
		).toContain('All statuses');
		expect(screen.queryByTestId('invite-drawer-open')).toBeNull();
		expect(mocks.useStaffTenantUsersQuery).toHaveBeenCalledWith(
			expect.objectContaining({
				tenantId: '11111111-1111-1111-1111-111111111111',
				status: undefined,
			}),
			{ enabled: true },
		);
	});

	test('renders a checkbox selection column but no Last active column', () => {
		renderRouteComponent(Route);

		expect(screen.queryByLabelText('Select all rows')).toBeTruthy();
		expect(screen.queryByText('Last active')).toBeNull();
	});

	test('renders the no-match state when search is active and no rows match', () => {
		mocks.search = { q: 'alex' };
		mocks.toStaffTenantUserRows.mockReturnValue([]);
		mocks.useStaffTenantUsersQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantUsersQuery>(
				buildQueryResult({
					data: {
						data: [],
						nextCursor: null,
					},
				}),
			),
		);

		renderRouteComponent(Route);

		expect(
			screen.getByTestId('staff-tenant-users-table-no-match'),
		).toBeTruthy();
		expect(screen.getByText('list-no-match-search')).toBeTruthy();
	});

	// The gate is structurally hard to reach through normal navigation (row
	// selection is pruned to the visible page every fetch, and page size tops
	// out at BULK_ACTION_MAX_COUNT — see review-r2-tests.md F3/F4), but the
	// branch is real production code and must render correctly whenever the
	// selection count does exceed the limit.
	test('disables the bulk actions trigger and shows the max-count message once selection exceeds BULK_ACTION_MAX_COUNT', async () => {
		const manyRows = Array.from({ length: 101 }, (_, index) => ({
			id: `user-${index}`,
			userAccountId: `account-${index}`,
			displayName: `User ${index}`,
			email: `user-${index}@example.com`,
			isFullAccess: false,
			canBeChanged: true,
			canBeEdited: true,
			roles: [],
			roleItems: [],
			status: 'Active' as const,
			firstName: `User`,
			lastName: `${index}`,
			avatarUrl: null,
		}));
		mocks.toStaffTenantUserRows.mockReturnValue(manyRows);
		mocks.useStaffTenantUsersQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantUsersQuery>(
				buildQueryResult({
					data: {
						data: manyRows,
						nextCursor: null,
					},
				}),
			),
		);

		renderRouteComponent(Route);

		fireEvent.click(screen.getByRole('checkbox', { name: 'Select all rows' }));

		// #1400: the visible label is the accessible name even while capped.
		const moreActionsButton = await screen.findByRole('button', {
			name: 'Bulk actions',
		});
		expect(moreActionsButton.hasAttribute('disabled')).toBe(true);
		expect(moreActionsButton.getAttribute('title')).toBe(
			'Reduce your selection to at most 100 items (101 selected).',
		);
	});

	// #1400 (WCAG 2.5.3 label-in-name): the bulk trigger's accessible name
	// must EQUAL its visible "Bulk actions" label — both from one i18n key.
	test('the bulk trigger accessible name equals its visible Bulk actions label', async () => {
		renderRouteComponent(Route);

		fireEvent.click(screen.getByRole('checkbox', { name: 'Select all rows' }));

		const trigger = await screen.findByRole('button', {
			name: 'Bulk actions',
		});
		expect(trigger.getAttribute('aria-label')).toBe('Bulk actions');
		expect(screen.queryByRole('button', { name: 'More actions' })).toBeNull();
	});

	test('shows a reactivate action for a suspended user and a suspend action for an active one', async () => {
		const user = userEvent.setup();
		mocks.toStaffTenantUserRows.mockReturnValue([
			{
				id: 'user-1',
				userAccountId: 'account-1',
				displayName: 'Alex Johnson',
				email: 'alex@example.com',
				isFullAccess: true,
				canBeChanged: true,
				canBeEdited: true,
				roles: ['Owner'],
				roleItems: [
					{
						id: 'role-owner',
						name: 'Owner',
						isDefault: false,
						isFullAccess: true,
					},
				],
				status: 'Active',
				firstName: 'Alex',
				lastName: 'Johnson',
				avatarUrl: null,
			},
			{
				id: 'user-2',
				userAccountId: 'account-2',
				displayName: 'Jamie Lee',
				email: 'jamie@example.com',
				isFullAccess: false,
				canBeChanged: true,
				canBeEdited: true,
				roles: [],
				roleItems: [],
				status: 'Suspended',
				firstName: 'Jamie',
				lastName: 'Lee',
				avatarUrl: null,
			},
		]);

		renderRouteComponent(Route);

		const triggers = screen.getAllByRole('button', { name: /^Actions for/ });
		await user.click(triggers[0]);
		expect(
			await screen.findByRole('menuitem', { name: 'Suspend' }),
		).toBeTruthy();
		expect(screen.queryByRole('menuitem', { name: 'Reactivate' })).toBeNull();

		await user.click(triggers[0]);
		await user.click(triggers[1]);
		expect(
			await screen.findByRole('menuitem', { name: 'Reactivate' }),
		).toBeTruthy();
		expect(screen.queryByRole('menuitem', { name: 'Suspend' })).toBeNull();
	});

	test('suspends a user after explicit confirmation and invalidates tenant user and tenant details queries', async () => {
		const user = userEvent.setup();
		mocks.suspendMutation.mockResolvedValue({});

		renderRouteComponent(Route);

		await user.click(screen.getByRole('button', { name: /^Actions for/ }));
		await user.click(await screen.findByRole('menuitem', { name: 'Suspend' }));

		await waitFor(() =>
			expect(screen.getByRole('heading', { name: 'Suspend' })).toBeTruthy(),
		);
		fireEvent.click(
			screen.getAllByRole('button', { name: 'Suspend' }).slice(-1)[0],
		);

		await waitFor(() =>
			expect(mocks.suspendMutation).toHaveBeenCalledWith({
				tenantId: '11111111-1111-1111-1111-111111111111',
				userId: 'user-1',
			}),
		);
		await waitFor(() =>
			expect(mocks.invalidateAllStaffTenantScopes).toHaveBeenCalled(),
		);
	});

	test('leaves a failed row action to central feedback without a persistent bar', async () => {
		const user = userEvent.setup();
		mocks.suspendMutation.mockRejectedValue({
			kind: 'problem',
			status: 400,
			responseStatusCode: 400,
			title: 'Invalid tenant user',
			detail: 'Invalid tenant user',
		});

		renderRouteComponent(Route);

		await user.click(screen.getByRole('button', { name: /^Actions for/ }));
		await user.click(await screen.findByRole('menuitem', { name: 'Suspend' }));

		await waitFor(() =>
			expect(screen.getByRole('heading', { name: 'Suspend' })).toBeTruthy(),
		);
		fireEvent.click(
			screen.getAllByRole('button', { name: 'Suspend' }).slice(-1)[0],
		);

		await waitFor(() => expect(mocks.suspendMutation).toHaveBeenCalledOnce());
		expect(screen.queryByText('Invalid tenant user')).toBeNull();
		expect(screen.queryByTestId('logout-redirect')).toBeNull();
		expect(mocks.displayLocalMutationFailure).not.toHaveBeenCalled();
	});

	test('removes a user from the tenant after explicit confirmation', async () => {
		const user = userEvent.setup();
		mocks.removeMutation.mockResolvedValue({});

		renderRouteComponent(Route);

		await user.click(screen.getByRole('button', { name: /^Actions for/ }));
		await user.click(
			await screen.findByRole('menuitem', { name: 'Remove from tenant' }),
		);

		await waitFor(() =>
			expect(
				screen.getByRole('heading', { name: 'Remove from tenant' }),
			).toBeTruthy(),
		);
		fireEvent.click(
			screen
				.getAllByRole('button', { name: 'Remove from tenant' })
				.slice(-1)[0],
		);

		await waitFor(() =>
			expect(mocks.removeMutation).toHaveBeenCalledWith({
				tenantId: '11111111-1111-1111-1111-111111111111',
				userId: 'user-1',
			}),
		);
	});

	test('renders the not-found view without logging out for a malformed id', () => {
		mocks.useStaffTenantDetailsQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantDetailsQuery>(
				buildQueryResult({
					error: {
						status: 400,
						responseStatusCode: 400,
						title: 'Bad Request',
						detail: 'Invalid tenantId',
						translationKey: 'malformed-id',
					},
					isError: true,
				}),
			),
		);

		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-tenant-details-not-found')).toBeTruthy();
		expect(screen.queryByTestId('logout-redirect')).toBeNull();
	});

	test('keeps the user on the page for 403 query failures', () => {
		mocks.toStaffTenantUserRows.mockReturnValue([]);
		mocks.useStaffTenantUsersQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantUsersQuery>(
				buildQueryResult({
					error: {
						status: 403,
						responseStatusCode: 403,
						title: 'Forbidden',
						detail: 'Forbidden',
					},
					isError: true,
				}),
			),
		);

		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-tenant-users-table-error')).toBeTruthy();
		expect(screen.queryByTestId('logout-redirect')).toBeNull();
	});

	test('renders the table error state without logging out for ordinary problem failures', () => {
		mocks.toStaffTenantUserRows.mockReturnValue([]);
		mocks.useStaffTenantUsersQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantUsersQuery>(
				buildQueryResult({
					error: {
						status: 500,
						responseStatusCode: 500,
						title: 'Server Error',
						detail: 'Unexpected failure',
					},
					isError: true,
				}),
			),
		);

		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-tenant-users-table-error')).toBeTruthy();
		expect(screen.queryByTestId('logout-redirect')).toBeNull();
	});

	test('redirects to logout only when the tenant users query returns a 401 auth failure', () => {
		mocks.useStaffTenantUsersQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantUsersQuery>(
				buildQueryResult({
					error: {
						status: 401,
						responseStatusCode: 401,
						title: 'Unauthorized',
						detail: 'Session expired',
					},
					isError: true,
				}),
			),
		);

		renderRouteComponent(Route);

		expect(screen.getByTestId('logout-redirect')).toBeTruthy();
	});

	test('selecting a row reveals the floating selection bar; the role/status filters stay visible', async () => {
		renderRouteComponent(Route);

		expect(screen.queryByText('Bulk actions')).toBeNull();
		expect(screen.getByText('All roles')).toBeTruthy();

		fireEvent.click(screen.getByLabelText('Select Alex Johnson'));

		expect(await screen.findByText('1 selected')).toBeTruthy();
		expect(screen.getByText('Bulk actions')).toBeTruthy();
		expect(screen.getByTestId('floating-selection-bar')).toBeTruthy();
		// Toolbar no longer swaps — filters remain visible during selection.
		expect(screen.getByText('All roles')).toBeTruthy();
	});

	test('the role filter offers an "All roles" entry that clears the filter and closes the menu', async () => {
		mocks.search = { role: 'full_access' };
		renderRouteComponent(Route);

		fireEvent.click(
			screen.getByTestId('staff-tenant-users-role-filter-trigger'),
		);

		expect(
			await screen.findByTestId('staff-tenant-users-role-filter-all'),
		).toBeTruthy();
		fireEvent.click(screen.getByTestId('staff-tenant-users-role-filter-all'));

		expect(mocks.navigate).toHaveBeenCalledWith(
			expect.objectContaining({ replace: true }),
		);
		const [[navigatedArgs]] = mocks.navigate.mock.calls;
		const navigatedSearch = (
			navigatedArgs as { search: Record<string, unknown> }
		).search;
		expect(navigatedSearch.role).toBeUndefined();

		// The menu closes on selecting the exclusive "All roles" entry.
		await waitFor(() =>
			expect(
				screen.queryByTestId('staff-tenant-users-role-filter-all'),
			).toBeNull(),
		);
	});

	test('the status filter offers an "All statuses" entry that clears the filter and closes the menu', async () => {
		mocks.search = { status: 'active' };
		renderRouteComponent(Route);

		fireEvent.click(
			screen.getByTestId('staff-tenant-users-status-filter-trigger'),
		);

		expect(
			await screen.findByTestId('staff-tenant-users-status-filter-all'),
		).toBeTruthy();
		fireEvent.click(screen.getByTestId('staff-tenant-users-status-filter-all'));

		expect(mocks.navigate).toHaveBeenCalledWith(
			expect.objectContaining({ replace: true }),
		);
		const [[navigatedArgs]] = mocks.navigate.mock.calls;
		const navigatedSearch = (
			navigatedArgs as { search: Record<string, unknown> }
		).search;
		expect(navigatedSearch.status).toBeUndefined();

		// The menu closes on selecting the exclusive "All statuses" entry.
		await waitFor(() =>
			expect(
				screen.queryByTestId('staff-tenant-users-status-filter-all'),
			).toBeNull(),
		);
	});

	test('toggling an individual role keeps the menu open (multi-select)', async () => {
		renderRouteComponent(Route);

		fireEvent.click(
			screen.getByTestId('staff-tenant-users-role-filter-trigger'),
		);
		fireEvent.click(
			await screen.findByTestId('staff-tenant-users-role-filter-full_access'),
		);

		expect(mocks.navigate).toHaveBeenCalledWith(
			expect.objectContaining({
				search: expect.objectContaining({ role: 'full_access' }),
				replace: true,
			}),
		);
		// closeOnClick={false} on individual roles — the menu stays open.
		expect(
			screen.getByTestId('staff-tenant-users-role-filter-full_access'),
		).toBeTruthy();
	});

	test('exports the selected users as a csv download', async () => {
		const buffer = new ArrayBuffer(4);
		mocks.exportMutation.mockResolvedValue(buffer);

		renderRouteComponent(Route);

		fireEvent.click(screen.getByLabelText('Select Alex Johnson'));
		await chooseBulkAction('Export selected users', 'Bulk actions');

		await waitFor(() =>
			expect(mocks.exportMutation).toHaveBeenCalledWith({
				tenantId: '11111111-1111-1111-1111-111111111111',
				ids: ['user-1'],
				language: 'en',
			}),
		);
		await waitFor(() =>
			expect(mocks.downloadFile).toHaveBeenCalledWith({
				data: buffer,
				fileName: 'ACME-members-2026-07-12.csv',
				mimeType: 'text/csv',
			}),
		);
		expect(mocks.toastSuccess).toHaveBeenCalledOnce();
		// Export never removes rows from the view, so the filter-leave
		// warning must NOT accompany the export success toast.
		expect(mocks.toastSuccess).toHaveBeenCalledWith('Export completed.');
		expect(mocks.toastSuccess.mock.calls[0]).toHaveLength(1);
		expect(mocks.downloadFile.mock.invocationCallOrder[0]).toBeLessThan(
			mocks.toastSuccess.mock.invocationCallOrder[0],
		);
	});

	test('displays one local mutation failure when the export request rejects', async () => {
		const error = new Error('request failed');
		mocks.exportMutation.mockRejectedValue(error);

		renderRouteComponent(Route);

		fireEvent.click(screen.getByLabelText('Select Alex Johnson'));
		await chooseBulkAction('Export selected users', 'Bulk actions');

		await waitFor(() =>
			expect(mocks.displayLocalMutationFailure).toHaveBeenCalledOnce(),
		);
		expect(mocks.displayLocalMutationFailure).toHaveBeenCalledWith(
			error,
			'Export failed',
		);
		expect(mocks.downloadFile).not.toHaveBeenCalled();
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});

	test('shows one export failure when the response has no data', async () => {
		mocks.exportMutation.mockResolvedValue(undefined);

		renderRouteComponent(Route);

		fireEvent.click(screen.getByLabelText('Select Alex Johnson'));
		await chooseBulkAction('Export selected users', 'Bulk actions');

		await waitFor(() => expect(mocks.toastError).toHaveBeenCalledOnce());
		expect(mocks.toastError).toHaveBeenCalledWith('Export failed');
		expect(mocks.downloadFile).not.toHaveBeenCalled();
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});

	test('shows one export failure when download post-processing throws', async () => {
		mocks.exportMutation.mockResolvedValue(new ArrayBuffer(4));
		mocks.downloadFile.mockImplementation(() => {
			throw new Error('download failed');
		});

		renderRouteComponent(Route);

		fireEvent.click(screen.getByLabelText('Select Alex Johnson'));
		await chooseBulkAction('Export selected users', 'Bulk actions');

		await waitFor(() => expect(mocks.toastError).toHaveBeenCalledOnce());
		expect(mocks.toastError).toHaveBeenCalledWith('Export failed');
		expect(mocks.displayLocalMutationFailure).not.toHaveBeenCalled();
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});

	test('removes selected users after explicit confirmation and shows a success summary', async () => {
		mocks.bulkRemoveMutation.mockResolvedValue({
			succeededCount: 1,
			failedCount: 0,
			failedItems: [],
		});

		renderRouteComponent(Route);

		fireEvent.click(screen.getByLabelText('Select Alex Johnson'));
		await chooseBulkAction('Remove selected from tenant', 'Bulk actions');

		await waitFor(() =>
			expect(
				screen.getByRole('heading', { name: 'Remove selected from tenant' }),
			).toBeTruthy(),
		);
		fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

		await waitFor(() =>
			expect(mocks.bulkRemoveMutation).toHaveBeenCalledWith({
				tenantId: '11111111-1111-1111-1111-111111111111',
				userIds: ['user-1'],
			}),
		);
		await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledOnce());
		expect(mocks.toastSuccess).toHaveBeenCalledWith(
			'Successfully removed 1 users from this tenant.',
			'Some rows may no longer appear in the filtered view.',
		);
		expect(
			screen.queryByText('Successfully removed 1 users from this tenant.'),
		).toBeNull();
		expect(mocks.invalidateAllStaffTenantScopes).toHaveBeenCalled();
	});

	test('reports a partial-success message when some bulk-removed users fail', async () => {
		mocks.bulkRemoveMutation.mockResolvedValue({
			succeededCount: 1,
			failedCount: 1,
			failedItems: [],
		});

		renderRouteComponent(Route);

		fireEvent.click(screen.getByLabelText('Select Alex Johnson'));
		await chooseBulkAction('Remove selected from tenant', 'Bulk actions');

		await waitFor(() =>
			expect(
				screen.getByRole('heading', { name: 'Remove selected from tenant' }),
			).toBeTruthy(),
		);
		fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

		await waitFor(() => expect(mocks.toastError).toHaveBeenCalledOnce());
		expect(mocks.toastError).toHaveBeenCalledWith(
			'Removed 1 users, 1 failed.',
			'Some rows may no longer appear in the filtered view.',
		);
		expect(mocks.invalidateAllStaffTenantScopes).toHaveBeenCalled();
	});

	test('reports a failure message when every bulk-removed user fails', async () => {
		mocks.bulkRemoveMutation.mockResolvedValue({
			succeededCount: 0,
			failedCount: 1,
			failedItems: [],
		});

		renderRouteComponent(Route);

		fireEvent.click(screen.getByLabelText('Select Alex Johnson'));
		await chooseBulkAction('Remove selected from tenant', 'Bulk actions');

		await waitFor(() =>
			expect(
				screen.getByRole('heading', { name: 'Remove selected from tenant' }),
			).toBeTruthy(),
		);
		fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

		await waitFor(() => expect(mocks.toastError).toHaveBeenCalledOnce());
		// Total failure (succeededCount === 0): no row left the view, so
		// the filter-leave warning is suppressed -- only the plain failure
		// message rides, with an explicit undefined second arg.
		expect(mocks.toastError).toHaveBeenCalledWith(
			'Failed to remove selected users from this tenant.',
			undefined,
		);
		expect(mocks.toastError.mock.calls[0]).toHaveLength(2);
		expect(mocks.displayLocalMutationFailure).not.toHaveBeenCalled();
		expect(mocks.invalidateAllStaffTenantScopes).toHaveBeenCalled();
	});

	// #1442: the bulk-remove catch block consults the REAL
	// shouldLogoutForFailure helper (not mocked in this suite), so a 401
	// rejection drives the route into its logout redirect.
	test('logs out through the real failure helper when bulk removal rejects with 401', async () => {
		mocks.bulkRemoveMutation.mockRejectedValue({
			status: 401,
			responseStatusCode: 401,
			title: 'Unauthorized',
			detail: 'Session expired',
		});

		renderRouteComponent(Route);

		fireEvent.click(screen.getByLabelText('Select Alex Johnson'));
		await chooseBulkAction('Remove selected from tenant', 'Bulk actions');
		await screen.findByRole('heading', {
			name: 'Remove selected from tenant',
		});
		fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

		await waitFor(() =>
			expect(mocks.bulkRemoveMutation).toHaveBeenCalledOnce(),
		);
		await waitFor(() =>
			expect(screen.getByTestId('logout-redirect')).toBeTruthy(),
		);
		expect(mocks.displayLocalMutationFailure).not.toHaveBeenCalled();
		expect(mocks.toastError).not.toHaveBeenCalled();
	});

	// Same path, non-auth status: the real helper classifies 403 as a stay-
	// logged-in failure and the route keeps local feedback ownership.
	test('keeps local failure feedback when bulk removal rejects with 403', async () => {
		const error = {
			status: 403,
			responseStatusCode: 403,
			title: 'Forbidden',
			detail: 'No permission to remove users',
		};
		mocks.bulkRemoveMutation.mockRejectedValue(error);

		renderRouteComponent(Route);

		fireEvent.click(screen.getByLabelText('Select Alex Johnson'));
		await chooseBulkAction('Remove selected from tenant', 'Bulk actions');
		await screen.findByRole('heading', {
			name: 'Remove selected from tenant',
		});
		fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

		await waitFor(() =>
			expect(mocks.displayLocalMutationFailure).toHaveBeenCalledOnce(),
		);
		expect(mocks.displayLocalMutationFailure).toHaveBeenCalledWith(
			error,
			'Failed to remove selected users from this tenant.',
		);
		expect(screen.queryByTestId('logout-redirect')).toBeNull();
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});
	test('displays one local failure when bulk removal rejects', async () => {
		const error = new Error('bulk request failed');
		mocks.bulkRemoveMutation.mockRejectedValue(error);
		renderRouteComponent(Route);

		fireEvent.click(screen.getByLabelText('Select Alex Johnson'));
		await chooseBulkAction('Remove selected from tenant', 'Bulk actions');
		await screen.findByRole('heading', {
			name: 'Remove selected from tenant',
		});
		fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

		await waitFor(() =>
			expect(mocks.displayLocalMutationFailure).toHaveBeenCalledOnce(),
		);
		expect(mocks.displayLocalMutationFailure).toHaveBeenCalledWith(
			error,
			'Failed to remove selected users from this tenant.',
		);
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
		expect(mocks.toastError).not.toHaveBeenCalled();
	});
});

describe('makeTenantUserColumns column widths', () => {
	test('applies a fixed width to every column except the fluid name column', () => {
		const columns = makeTenantUserColumns(
			'11111111-1111-1111-1111-111111111111',
			identityT,
			() => undefined,
		);
		const widthById = Object.fromEntries(
			columns.map((column: ColumnDef<StaffTenantUserRow>) => [
				column.id,
				column.meta?.width,
			]),
		);

		expect(widthById).toEqual({
			name: 'fluid',
			is_full_access: 180,
			status: 180,
			actions: 40,
		});
	});

	test('hides the access column below the 768px breakpoint, keeping name/status/actions', () => {
		const columns = makeTenantUserColumns(
			'11111111-1111-1111-1111-111111111111',
			identityT,
			() => undefined,
		);
		const hideBelowById = Object.fromEntries(
			columns.map((column: ColumnDef<StaffTenantUserRow>) => [
				column.id,
				column.meta?.hideBelow,
			]),
		);

		expect(hideBelowById).toEqual({
			name: undefined,
			is_full_access: 768,
			status: undefined,
			actions: undefined,
		});
	});
});

describe('tenant user access chip mapping', () => {
	test('maps full access to the amber chip and standard access to the neutral chip', () => {
		expect(tenantUserAccessChipClassName(true)).toContain('--amber');
		expect(tenantUserAccessChipClassName(false)).toContain('--outline');
	});
});

describe('parseTenantUserStatusFilter', () => {
	test('parses known comma-separated statuses and drops unknown tokens', () => {
		expect(parseTenantUserStatusFilter('active,bogus,suspended')).toEqual([
			'active',
			'suspended',
		]);
		expect(parseTenantUserStatusFilter(undefined)).toEqual([]);
	});
});

describe('parseTenantUserRoleFilter', () => {
	test('parses known comma-separated roles, drops unknown tokens, and dedupes', () => {
		expect(
			parseTenantUserRoleFilter('full_access,bogus,standard,full_access'),
		).toEqual(['full_access', 'standard']);
		expect(parseTenantUserRoleFilter(undefined)).toEqual([]);
	});
});
