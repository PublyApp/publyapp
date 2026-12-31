/**
 * @vitest-environment jsdom
 */
import {
	act,
	cleanup,
	fireEvent,
	screen,
	within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
	StaffRoleUserRow,
	StaffRoleUsersQueryVariables,
} from '~/lib/query/staff-role-users';
import type {
	StaffPermissionCatalogQueryVariables,
	StaffRoleDetailsQueryVariables,
	StaffRolePermissionKeysQueryVariables,
	toAssignedStaffPermissionGroups,
	toStaffRoleDetails,
} from '~/lib/query/staff-roles';

import type { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

const mocks = vi.hoisted(() => ({
	viewer:
		'full' as keyof typeof import('~/__tests__/support/staff-viewer').VIEWERS,
	isReady: true,
	isFailed: false,
	useStaffRoleDetailsQuery:
		vi.fn<
			(variables: StaffRoleDetailsQueryVariables) => Record<string, unknown>
		>(),
	useStaffRolePermissionKeysQuery:
		vi.fn<
			(
				variables: StaffRolePermissionKeysQueryVariables,
			) => Record<string, unknown>
		>(),
	useStaffPermissionCatalogQuery:
		vi.fn<
			(
				variables: StaffPermissionCatalogQueryVariables,
			) => Record<string, unknown>
		>(),
	useStaffRoleUsersQuery:
		vi.fn<
			(
				variables: StaffRoleUsersQueryVariables,
				options?: { enabled?: boolean },
			) => Record<string, unknown>
		>(),
	shouldLogoutForFailure: vi.fn<typeof shouldLogoutForFailure>(() => false),
	navigate:
		vi.fn<
			(options: {
				search: (previous: Record<string, unknown>) => Record<string, unknown>;
			}) => void
		>(),
	search: {},
	blockerResolver: {
		status: 'idle' as 'idle' | 'blocked',
		proceed: undefined as (() => void) | undefined,
		reset: undefined as (() => void) | undefined,
	},
	capturedShouldBlockFn: undefined as (() => boolean) | undefined,
	drawerProps: undefined as Record<string, unknown> | undefined,
	canAssign: true,
	assignSetOpen: vi.fn<(isOpen: boolean) => void>(),
}));

vi.mock('@tanstack/react-router', () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useParams: () => ({
			roleId: '11111111-1111-1111-1111-111111111111',
		}),
		useNavigate: () => mocks.navigate,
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
	useBlocker: (opts: {
		enableBeforeUnload?: boolean;
		shouldBlockFn: () => boolean;
	}) => {
		mocks.capturedShouldBlockFn = opts.shouldBlockFn;
		return mocks.blockerResolver;
	},
}));

vi.mock('~/components/error-views/LogoutRedirect', () => ({
	LogoutRedirect: () => <div data-testid="logout-redirect">logout</div>,
}));

vi.mock('~/components/error-views/View403', () => ({
	View403: () => <div data-testid="forbidden-view">forbidden</div>,
}));

vi.mock('~/lib/query/staff-roles', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-roles')>();

	return {
		...actual,
		toAssignedStaffPermissionGroups: vi.fn<
			typeof toAssignedStaffPermissionGroups
		>(() => []),
		// #980: the real mapper derives the fallback style, so the identity-tile
		// tests below exercise the production mapping path, not a mock.
		toStaffRoleDetails: vi.fn<typeof toStaffRoleDetails>(
			actual.toStaffRoleDetails,
		),
		useStaffRoleDetailsQuery: mocks.useStaffRoleDetailsQuery,
		useStaffRolePermissionKeysQuery: mocks.useStaffRolePermissionKeysQuery,
		useStaffPermissionCatalogQuery: mocks.useStaffPermissionCatalogQuery,
	};
});

vi.mock('~/lib/query/staff-role-users', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-role-users')>();

	return {
		...actual,
		toStaffRoleUserRows: vi.fn<
			(users: StaffRoleUserRow[] | null | undefined) => StaffRoleUserRow[]
		>((users) => users ?? []),
		useStaffRoleUsersQuery: mocks.useStaffRoleUsersQuery,
	};
});

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.shouldLogoutForFailure,
}));

// #819: the drawer itself has its own suite — here it is a recording stub so
// these tests prove the PAGE wires it up (open flag from ?edit=1, role,
// save/close callbacks).
vi.mock('./$roleId/_role-edit-details-drawer', () => ({
	StaffRoleEditDetailsDrawer: (props: Record<string, unknown>) => {
		mocks.drawerProps = props;

		return (
			<div data-testid="staff-role-edit-details-drawer-stub">
				{props.isOpen ? 'drawer-open' : 'drawer-closed'}
			</div>
		);
	},
}));

// The wiring has its own suite (`_use-assign-members.test.tsx`).
vi.mock('./$roleId/_use-assign-members', () => ({
	useAssignMembers: () => ({
		canAssign: mocks.canAssign,
		setOpen: mocks.assignSetOpen,
	}),
}));
vi.mock('./$roleId/_assign-members-drawer', () => ({
	AssignMembersDrawer: () => <div data-testid="assign-members-stub" />,
}));

vi.mock('~/components/ui/confirm-dialog', () => ({
	ConfirmDialog: ({
		isOpen,
		title,
		onConfirm,
	}: {
		isOpen: boolean;
		title?: string;
		onConfirm?: () => void;
	}) =>
		isOpen ? (
			<div data-testid="confirm-dialog" role="alertdialog">
				{title}
				<button type="button" onClick={onConfirm}>
					leave-page
				</button>
			</div>
		) : null,
}));

import { renderRouteComponent } from '~/__tests__/support/render-route';
import { buildQueryResult } from '~/test-helpers/build-query-result';

import { Route } from './$roleId';

vi.mock('~/lib/permissions/use-staff-rights', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/permissions/use-staff-rights')>();
	const { VIEWERS } = await import('~/__tests__/support/staff-viewer');
	return {
		...actual,
		useStaffRights: () => ({
			...actual.toStaffRights(
				mocks.isReady ? VIEWERS[mocks.viewer] : undefined,
			),
			isReady: mocks.isReady,
			isFailed: mocks.isFailed,
			error: null,
			retry: () => undefined,
		}),
	};
});
vi.mock('~/lib/permissions/use-holds-all-staff-permissions', () => ({
	useHoldsAllStaffPermissions: () => true,
	useIsFullAccessStaff: () => true,
}));

describe('staff role details route', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.shouldLogoutForFailure.mockReturnValue(false);
		mocks.useStaffRoleDetailsQuery.mockReturnValue(
			buildQueryResult({
				data: {
					role: {
						id: '11111111-1111-1111-1111-111111111111',
						name: 'Platform admin',
						description: 'Full access',
						userAccountCount: 2,
						icon: 'shield-check',
						tone: '5',
					},
				},
			}),
		);
		mocks.useStaffRolePermissionKeysQuery.mockReturnValue(
			buildQueryResult({
				data: {
					permissionKeys: ['staff.users.read'],
				},
			}),
		);
		mocks.useStaffPermissionCatalogQuery.mockReturnValue(buildQueryResult());
		mocks.useStaffRoleUsersQuery.mockReturnValue(buildQueryResult());
	});

	afterEach(() => {
		cleanup();
		mocks.viewer = 'full';
		mocks.isReady = true;
		mocks.isFailed = false;
	});

	test('renders forbidden when the permission catalog query returns 403', () => {
		mocks.useStaffPermissionCatalogQuery.mockReturnValue(
			buildQueryResult({
				error: {
					status: 403,
					responseStatusCode: 403,
					title: 'Forbidden',
					detail: 'Forbidden',
				},
				isError: true,
			}),
		);

		renderRouteComponent(Route);

		expect(screen.getByTestId('forbidden-view')).toBeTruthy();
		expect(screen.queryByTestId('logout-redirect')).toBeNull();
	});

	test('renders the role page while the permission catalog is still pending, gating only the count (#2341 M1)', () => {
		mocks.useStaffPermissionCatalogQuery.mockReturnValue(
			buildQueryResult({ isPending: true }),
		);

		renderRouteComponent(Route);

		// The catalog only feeds the optional "N of M" count: while it is in
		// flight the whole detail page must stay rendered, not be replaced by
		// a bare spinner.
		expect(screen.getByTestId('staff-role-details-page')).toBeTruthy();
	});

	test('omits the member count metric entirely when it is null, instead of fabricating "0 members" or an em-dash (r5-F5)', () => {
		mocks.useStaffRoleDetailsQuery.mockReturnValue(
			buildQueryResult({
				data: {
					role: {
						id: '11111111-1111-1111-1111-111111111111',
						name: 'Empty role',
						description: 'No description',
						userAccountCount: null,
					},
				},
			}),
		);

		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-role-details-page')).toBeTruthy();
		const body = document.body.textContent ?? '';
		expect(body).not.toMatch(/0 member/);
		// A bare em-dash standing in for the unavailable count is just as
		// dishonest as fabricating "0 members" — both look like real data.
		expect(body).not.toContain('—');
	});

	test('renders a back link to the staff roles list', () => {
		renderRouteComponent(Route);

		const backLink = screen.getByRole('link', {
			name: /back-to-roles/,
		}) as HTMLAnchorElement;
		expect(backLink.getAttribute('href')).toBe('/staff/roles');
		expect(backLink.className).toContain('publy-back-link');
	});

	test('truncates the description with the full text in a title tooltip', () => {
		renderRouteComponent(Route);

		const description = screen.getByText('Full access');
		expect(description.className).toContain('truncate');
		expect(description.getAttribute('title')).toBe('Full access');
	});

	test('does not set a title tooltip when the description is empty', () => {
		mocks.useStaffRoleDetailsQuery.mockReturnValue(
			buildQueryResult({
				data: {
					role: {
						id: '11111111-1111-1111-1111-111111111111',
						name: 'Empty role',
						description: null,
						userAccountCount: 0,
					},
				},
			}),
		);

		renderRouteComponent(Route);

		const description = screen.getByText('no-description');
		expect(description.getAttribute('title')).toBeNull();
	});

	test('does not render a fabricated "Custom" chip in the identity header', () => {
		renderRouteComponent(Route);

		const header = within(screen.getByTestId('staff-role-identity-header'));
		expect(header.queryByText('Custom')).toBeNull();
		expect(header.getByText('role')).toBeTruthy();
	});

	test('renders the persisted icon tone on the identity tile (#980)', () => {
		renderRouteComponent(Route);

		const header = screen.getByTestId('staff-role-identity-header');
		const tile = header.querySelector('.publy-role-detail-tile');
		expect(tile).not.toBeNull();
		expect(tile?.getAttribute('data-tone')).toBe('5');
	});

	test('renders loading state for the members preview while users query is pending', () => {
		mocks.useStaffRoleUsersQuery.mockReturnValue(
			buildQueryResult({ isPending: true }),
		);

		renderRouteComponent(Route);

		expect(screen.getByText('loading-staff-role')).toBeTruthy();
		expect(screen.queryByText('no-members-yet')).toBeNull();
	});

	test('renders permission-specific members error for 403', () => {
		mocks.useStaffRoleUsersQuery.mockReturnValue(
			buildQueryResult({
				error: {
					status: 403,
					responseStatusCode: 403,
					title: 'Forbidden',
					detail: 'Forbidden',
				},
				isError: true,
			}),
		);

		renderRouteComponent(Route);

		expect(
			screen.getByText('no-permission-to-view-assigned-users'),
		).toBeTruthy();
		expect(screen.queryByText('no-members-yet')).toBeNull();
	});

	test('renders retryable members preview error for non-403 failures', () => {
		mocks.useStaffRoleUsersQuery.mockReturnValue(
			buildQueryResult({
				error: {
					status: 500,
					responseStatusCode: 500,
					title: 'Server Error',
					detail: 'Oops',
				},
				isError: true,
			}),
		);

		renderRouteComponent(Route);

		expect(screen.getByText('problem-loading-staff-role-details')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'try-again' })).toBeTruthy();
	});

	test('keeps the shown member rows when a refetch fails with cached data (#2341 M2)', () => {
		mocks.useStaffRoleUsersQuery.mockReturnValue(
			buildQueryResult({
				data: {
					users: [
						{
							id: 'u1',
							firstName: 'Ada',
							lastName: 'Lovelace',
							email: 'ada@example.com',
							avatarUrl: null,
						},
					],
					count: 1,
				},
				// A dropped connection on a window-focus refetch: the rows are
				// already on screen and must not be swapped for an error view.
				error: new TypeError('Failed to fetch'),
				isError: true,
			}),
		);

		renderRouteComponent(Route);

		expect(screen.getByText('Ada Lovelace')).toBeTruthy();
		expect(screen.queryByText('problem-loading-staff-role-details')).toBeNull();
	});

	test('shows the retryable error on a first-load members network failure (#2341 M2)', () => {
		mocks.useStaffRoleUsersQuery.mockReturnValue(
			buildQueryResult({
				error: new TypeError('Failed to fetch'),
				isError: true,
			}),
		);

		renderRouteComponent(Route);

		expect(screen.getByText('problem-loading-staff-role-details')).toBeTruthy();
		expect(screen.getByRole('button', { name: 'try-again' })).toBeTruthy();
	});

	test('logs out when the assigned-users query returns an auth failure', () => {
		mocks.shouldLogoutForFailure.mockImplementation(
			(error: unknown) =>
				typeof error === 'object' &&
				error !== null &&
				'status' in error &&
				(error as { status?: number }).status === 401,
		);
		mocks.useStaffRoleUsersQuery.mockReturnValue(
			buildQueryResult({
				error: {
					status: 401,
					responseStatusCode: 401,
					title: 'Unauthorized',
					detail: 'Unauthorized',
				},
				isError: true,
			}),
		);

		renderRouteComponent(Route);

		expect(screen.getByTestId('logout-redirect')).toBeTruthy();
		expect(screen.queryByText('problem-loading-staff-role-details')).toBeNull();
	});

	test('shows no members only after a successful users load with no rows', () => {
		mocks.useStaffRoleUsersQuery.mockReturnValue(
			buildQueryResult({
				data: { users: [], count: 0 },
			}),
		);

		renderRouteComponent(Route);

		expect(screen.getByText('no-members-yet')).toBeTruthy();
	});

	test('opens the add-members panel from the header button', () => {
		renderRouteComponent(Route);

		fireEvent.click(screen.getByRole('button', { name: 'add-people-title' }));

		expect(mocks.assignSetOpen).toHaveBeenCalledWith(true);
	});

	test('has no add-members button without the permissions', () => {
		mocks.canAssign = false;
		try {
			renderRouteComponent(Route);
			expect(
				screen.queryByRole('button', { name: 'add-people-title' }),
			).toBeNull();
		} finally {
			mocks.canAssign = true;
		}
	});

	test('does not show edit-permissions link and keeps view-all pointing to role users', () => {
		renderRouteComponent(Route);

		expect(screen.queryByText('edit-permissions')).toBeNull();
		const viewAllLink = screen.getByRole('link', {
			name: 'view-all-assigned-users',
		}) as HTMLAnchorElement;
		expect(viewAllLink.getAttribute('href')).toBe(
			'/staff/roles/11111111-1111-1111-1111-111111111111/users',
		);
	});

	test('does not render a fabricated "Type" row in the About card', () => {
		renderRouteComponent(Route);

		const page = within(screen.getByTestId('staff-role-details-page'));
		expect(page.queryByText('Type')).toBeNull();
		expect(page.queryByText('Custom')).toBeNull();
	});
});

// #819 — the detail page hosts the edit drawer behind `?edit=1`, with an
// Edit button in the identity header and a nav guard over a dirty draft.
describe('staff role details route — edit drawer (#819)', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.shouldLogoutForFailure.mockReturnValue(false);
		mocks.search = {};
		mocks.blockerResolver.status = 'idle';
		mocks.blockerResolver.proceed = undefined;
		mocks.blockerResolver.reset = undefined;
		mocks.capturedShouldBlockFn = undefined;
		mocks.drawerProps = undefined;
		mocks.useStaffRoleDetailsQuery.mockReturnValue(
			buildQueryResult({
				data: {
					role: {
						id: '11111111-1111-1111-1111-111111111111',
						name: 'Platform admin',
						description: 'Full access',
						userAccountCount: 2,
						icon: 'shield-check',
						tone: '5',
					},
				},
			}),
		);
		mocks.useStaffRolePermissionKeysQuery.mockReturnValue(
			buildQueryResult({
				data: {
					permissionKeys: ['staff.users.read'],
				},
			}),
		);
		mocks.useStaffPermissionCatalogQuery.mockReturnValue(buildQueryResult());
		mocks.useStaffRoleUsersQuery.mockReturnValue(buildQueryResult());
	});

	afterEach(() => {
		cleanup();
		mocks.viewer = 'full';
		mocks.isReady = true;
		mocks.isFailed = false;
	});

	test('renders an Edit button in the identity header that opens the drawer via ?edit=1', async () => {
		renderRouteComponent(Route);

		fireEvent.click(
			screen.getByRole('button', { name: 'edit-role-aria-label' }),
		);

		expect(mocks.navigate).toHaveBeenCalledTimes(1);
		const [options] = mocks.navigate.mock.calls[0] as [
			{
				search: (previous: Record<string, unknown>) => Record<string, unknown>;
				resetScroll?: boolean;
			},
		];
		expect(options.search({})).toEqual({ edit: 1 });
		expect(options.resetScroll).toBe(false);
	});

	test('opens the drawer when ?edit=1 is set, feeding it the loaded role', () => {
		mocks.search = { edit: 1 };

		renderRouteComponent(Route);

		expect(mocks.drawerProps).toBeTruthy();
		expect(mocks.drawerProps?.isOpen).toBe(true);
		expect(mocks.drawerProps?.role).toEqual({
			id: '11111111-1111-1111-1111-111111111111',
			name: 'Platform admin',
			description: 'Full access',
			userAccountCount: 2,
			isFullAccess: false,
			mayGive: false,
			icon: 'shield-check',
			iconTone: '5',
		});
		expect(
			screen.getByTestId('staff-role-edit-details-drawer-stub').textContent,
		).toBe('drawer-open');
	});

	test('keeps the drawer closed for a viewer without the update right, even with ?edit=1', () => {
		mocks.viewer = 'readOnly';
		mocks.search = { edit: 1 };

		renderRouteComponent(Route);

		expect(mocks.drawerProps?.isOpen).toBe(false);
	});

	test('keeps the drawer closed, and the flag in the address, while the rights load', () => {
		mocks.viewer = 'full';
		mocks.isReady = false;
		mocks.search = { edit: 1 };

		renderRouteComponent(Route);

		expect(mocks.drawerProps?.isOpen).toBe(false);
		expect(mocks.navigate).not.toHaveBeenCalled();
	});

	test('keeps the drawer closed when the rights failed to load', () => {
		mocks.isReady = false;
		mocks.isFailed = true;
		mocks.search = { edit: 1 };

		renderRouteComponent(Route);

		expect(mocks.drawerProps?.isOpen).toBe(false);
	});

	test('keeps the drawer closed without ?edit=1', () => {
		renderRouteComponent(Route);

		expect(mocks.drawerProps?.isOpen).toBe(false);
		expect(
			screen.getByTestId('staff-role-edit-details-drawer-stub').textContent,
		).toBe('drawer-closed');
	});

	test('closing the drawer drops ?edit from the URL and preserves other search keys', () => {
		mocks.search = { edit: 1 };
		renderRouteComponent(Route);

		const onOpenChange = mocks.drawerProps?.onOpenChange as (
			isOpen: boolean,
		) => void;
		onOpenChange(false);

		expect(mocks.navigate).toHaveBeenCalledTimes(1);
		const [options] = mocks.navigate.mock.calls[0] as [
			{
				search: (previous: Record<string, unknown>) => Record<string, unknown>;
				resetScroll?: boolean;
			},
		];
		expect(options.resetScroll).toBe(false);
		const nextSearch = options.search({ q: 'x', edit: 1 });
		expect(nextSearch.edit).toBeUndefined();
		expect(nextSearch.q).toBe('x');
	});

	test('a successful save closes the drawer via the same URL flag', () => {
		mocks.search = { edit: 1 };
		renderRouteComponent(Route);

		const onSaved = mocks.drawerProps?.onSaved as (roleId: string) => void;
		onSaved('11111111-1111-1111-1111-111111111111');

		expect(mocks.navigate).toHaveBeenCalledTimes(1);
		const [options] = mocks.navigate.mock.calls[0] as [
			{
				search: (previous: Record<string, unknown>) => Record<string, unknown>;
			},
		];
		expect(options.search({ edit: 1 }).edit).toBeUndefined();
	});

	test('the session-expiry callback redirects to logout', () => {
		mocks.search = { edit: 1 };
		renderRouteComponent(Route);

		const onSessionExpired = mocks.drawerProps?.onSessionExpired as () => void;
		act(() => {
			onSessionExpired();
		});

		expect(screen.getByTestId('logout-redirect')).toBeTruthy();
	});

	test('the nav guard blocks only while the open drawer reports a dirty draft', () => {
		mocks.search = { edit: 1 };
		renderRouteComponent(Route);

		// Clean draft: never blocks.
		expect(mocks.capturedShouldBlockFn?.()).toBe(false);

		// Dirty report from the drawer while open: blocks.
		const onDirtyChange = mocks.drawerProps?.onDirtyChange as (
			isDirty: boolean,
		) => void;
		act(() => {
			onDirtyChange(true);
		});
		expect(mocks.capturedShouldBlockFn?.()).toBe(true);

		// App-initiated close bypasses its own transition...
		const onOpenChange = mocks.drawerProps?.onOpenChange as
			| ((isOpen: boolean) => void)
			| undefined;
		act(() => {
			onDirtyChange(false);
			onOpenChange?.(false);
		});
		expect(mocks.capturedShouldBlockFn?.()).toBe(false);

		// ...and a stale dirty flag after close must not re-arm it.
		act(() => {
			onDirtyChange(true);
		});
		expect(mocks.capturedShouldBlockFn?.()).toBe(false);
	});

	test('shows the unsaved-changes dialog when blocked, and Leave page proceeds', () => {
		mocks.search = { edit: 1 };
		mocks.blockerResolver.status = 'blocked';
		mocks.blockerResolver.proceed = vi.fn<() => void>();
		renderRouteComponent(Route);

		expect(screen.getByTestId('confirm-dialog')).toBeTruthy();

		fireEvent.click(screen.getByRole('button', { name: 'leave-page' }));
		expect(mocks.blockerResolver.proceed).toHaveBeenCalled();
	});

	test('shows « Accès complet » and hides the edit action for the full-access system role (#2327)', () => {
		mocks.useStaffRoleDetailsQuery.mockReturnValue(
			buildQueryResult({
				data: {
					role: {
						id: '11111111-1111-1111-1111-111111111111',
						name: 'Staff Owner',
						description: 'Full access',
						userAccountCount: 0,
						isFullAccess: true,
					},
				},
			}),
		);
		mocks.useStaffRolePermissionKeysQuery.mockReturnValue(
			buildQueryResult({ data: { permissionKeys: [] } }),
		);

		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-role-full-access-note')).toBeTruthy();
		expect(screen.queryByText('no-permissions-assigned-to-role')).toBeNull();
		expect(screen.queryByTestId('staff-role-edit-button')).toBeNull();
		expect(screen.getAllByText('full-access').length).toBeGreaterThan(0);
		expect(
			screen.getByText('system-role-full-access-description'),
		).toBeTruthy();
	});
});
