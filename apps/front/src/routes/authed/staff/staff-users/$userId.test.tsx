/**
 * @vitest-environment jsdom
 */
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { displayLocalMutationFailure } from '~/lib/mutation-feedback/mutation-toast';
import type {
	StaffUserDetailsQueryVariables,
	StaffUserRolesQueryVariables,
	toAssignedStaffRoles,
	toStaffUserDetails,
} from '~/lib/query/staff-users';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

import { useStaffUserOverviewContext } from './$userId/_overview-context';

type MutateAsync = (variables: StaffUserDetailsQueryVariables) => Promise<void>;
type FakeMutationHook = () => ReturnType<typeof buildMutationResult>;
type FakeQueryHook = (
	variables: StaffUserDetailsQueryVariables | StaffUserRolesQueryVariables,
) => ReturnType<typeof buildQueryResult>;

const mocks = vi.hoisted(() => ({
	viewer: 'full' as 'full' | 'limited' | 'readOnly',
	ownUserId: 'someone-else',
	toAssignedStaffRoles: vi.fn<typeof toAssignedStaffRoles>(),
	toStaffUserDetails: vi.fn<typeof toStaffUserDetails>(),
	useStaffUserRolesQuery: vi.fn<FakeQueryHook>(),
	useStaffUserDetailsQuery: vi.fn<FakeQueryHook>(),
	useDeleteStaffUserMutation: vi.fn<FakeMutationHook>(),
	deleteMutateAsync: vi.fn<MutateAsync>().mockResolvedValue(undefined),
	useReactivateStaffUserMutation: vi.fn<FakeMutationHook>(),
	useSuspendStaffUserMutation: vi.fn<FakeMutationHook>(),
	shouldLogoutForFailure: vi.fn<(error: unknown) => boolean>(() => false),
	displayLocalMutationFailure: vi.fn<typeof displayLocalMutationFailure>(),
	toastSuccess: vi.fn<(message: string, description?: string) => void>(),
	navigate: vi
		.fn<(options: { to: string }) => Promise<void>>()
		.mockResolvedValue(undefined),
	pathname: '/staff/staff-users/11111111-1111-1111-1111-111111111111/',
	queryClient: {
		invalidateQueries: vi
			.fn<(options: { queryKey: unknown[] }) => Promise<void>>()
			.mockResolvedValue(undefined),
		removeQueries: vi.fn<(options: { queryKey: unknown[] }) => void>(),
	},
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
	toastLocalMutationResult: { success: mocks.toastSuccess },
}));

vi.mock('@tanstack/react-router', () => ({
	useRouter: () => ({ invalidate: vi.fn<() => Promise<void>>() }),
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useParams: () => ({
			userId: '11111111-1111-1111-1111-111111111111',
		}),
	}),
	useNavigate: () => mocks.navigate,
	useRouterState: ({
		select,
	}: {
		select: (state: { location: { pathname: string } }) => void;
	}) => select({ location: { pathname: mocks.pathname } }),
	// Stands in for the real body-level danger zone (owned by `$userId/index.tsx`)
	// so this file can still exercise the mutation/dialog wiring that lives in
	// the parent route, now that suspend/delete are only reachable via context.
	Outlet: () => {
		const {
			onOpenSuspendDialog,
			onOpenDeleteDialog,
			isOwnAccount,
			canSuspend,
			canReactivate,
			isDeletePending,
			suspendLabelKey,
			query,
		} = useStaffUserOverviewContext();
		const suspendLabel =
			suspendLabelKey === 'reactivate' ? 'Reactivate' : 'Suspend';

		return (
			<div data-testid="staff-user-details-outlet" data-own={isOwnAccount}>
				<span data-testid="staff-user-details-outlet-roles-pending">
					{String(query.isPending)}
				</span>
				<button type="button" onClick={() => void query.refetch()}>
					Retry roles
				</button>
				<button
					type="button"
					onClick={onOpenSuspendDialog}
					disabled={!canSuspend && !canReactivate}
				>
					{suspendLabel}
				</button>
				<button
					type="button"
					onClick={onOpenDeleteDialog}
					disabled={isDeletePending}
				>
					Delete
				</button>
			</div>
		);
	},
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

const I18N_LABELS: TestLabelMap = {
	'back-to-staff-users': 'Back to staff users',
	'staff-user-not-found-title': 'staff member not found',
	'staff-user-not-found-description':
		'The staff member you are looking for does not exist or may have been removed.',
	'unable-to-load-staff-user': 'Unable to load this staff user',
	'problem-loading-staff-user-details':
		'There was a problem loading the staff user details.',
	'staff-user-payload-empty': 'The staff user payload was empty.',
	'try-again': 'Try Again',
	'loading-staff-user': 'Loading staff user…',
	'no-email-address': 'No email address',
	admin: 'Admin',
	user: 'User',
	'status-active': 'Active',
	'status-suspended': 'Suspended',
	'status-unknown': 'Unknown',
	unknown: 'Unknown',
	edit: 'Edit',
	overview: 'Overview',
	permissions: 'Permissions',
	activity: 'Activity',
	settings: 'Settings',
	suspend: 'Suspend',
	reactivate: 'Reactivate',
	'suspend-staff-user': 'Suspend staff member',
	'reactivate-staff-user': 'Reactivate staff member',
	'suspend-staff-user-confirm':
		'Are you sure you want to suspend this staff member? They will not be able to access the staff dashboard while suspended.',
	'reactivate-staff-user-confirm':
		'Are you sure you want to reactivate this staff member? They will regain access to the staff dashboard.',
	'confirm-delete-staff-user-title': 'Delete staff member',
	'confirm-delete-staff-user-message':
		'Are you sure you want to delete this staff member? This action cannot be easily undone.',
	delete: 'Delete',
	'delete-confirm-word': 'supprimer',
	'delete-confirm-instructions':
		'To delete this account, type “{{word}}” in the field below.',
	'confirm-delete-field-label': 'Confirm delete',
	'type-delete-to-confirm-placeholder': 'Type delete to confirm',
	'staff-user-suspended-success': 'This staff user has been suspended.',
	'staff-user-reactivated-success': 'This staff user has been reactivated.',
	'unable-to-suspend-staff-user': 'Unable to suspend this staff user.',
	'unable-to-reactivate-staff-user': 'Unable to reactivate this staff user.',
	'unable-to-delete-staff-user': 'Unable to delete this staff user.',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => {
			const resolvedKey = key.replace(/^common:/, '');
			return I18N_LABELS[resolvedKey] ?? resolvedKey;
		},
		i18n: {
			language: 'en',
		},
	}),
}));

vi.mock('@tanstack/react-query', () => ({
	useQueryErrorResetBoundary: () => ({ reset: vi.fn<() => void>() }),
	useQueryClient: () => mocks.queryClient,
}));

vi.mock('~/components/error-views/LogoutRedirect', () => ({
	LogoutRedirect: () => <div data-testid="logout-redirect">logout</div>,
}));

vi.mock('~/components/error-views/View403', () => ({
	View403: () => <div data-testid="forbidden-view">forbidden</div>,
}));

vi.mock('~/lib/query/auth', () => ({
	toCurrentUser: (data: { id: string } | undefined) => data ?? null,
	useCurrentUserQuery: () => ({ data: { id: mocks.ownUserId } }),
}));

vi.mock('~/lib/query/staff-users', () => ({
	// The route's query spec reads the router's declaration; this suite never
	// runs the loader, so the stub is never called.
	staffUsersApi: {
		details: {
			getKey: () => ['staffUsersApi.details'],
			getFetchOptions: () => ({
				queryKey: ['staffUsersApi.details'],
				queryFn: () => Promise.resolve({}),
			}),
		},
		roles: {
			getKey: () => ['staffUsersApi.roles'],
			getFetchOptions: () => ({
				queryKey: ['staffUsersApi.roles'],
				queryFn: () => Promise.resolve({}),
			}),
		},
	},
	invalidateStaffUsers: (queryClient: {
		invalidateQueries: (options: { queryKey: unknown[] }) => Promise<void>;
	}) => queryClient.invalidateQueries({ queryKey: ['staff', 'staff-users'] }),
	removeStaffUserDetails: (queryClient: {
		removeQueries: (options: { queryKey: unknown[] }) => void;
	}) => {
		queryClient.removeQueries({
			queryKey: ['staff', 'staff-users', 'details'],
		});
		queryClient.removeQueries({
			queryKey: ['staff', 'staff-users', 'roles'],
		});
	},
	toAssignedStaffRoles: mocks.toAssignedStaffRoles,
	toStaffUserDetails: mocks.toStaffUserDetails,
	useStaffUserRolesQuery: mocks.useStaffUserRolesQuery,
	useStaffUserDetailsQuery: mocks.useStaffUserDetailsQuery,
	useDeleteStaffUserMutation: mocks.useDeleteStaffUserMutation,
	useReactivateStaffUserMutation: mocks.useReactivateStaffUserMutation,
	useSuspendStaffUserMutation: mocks.useSuspendStaffUserMutation,
}));

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.shouldLogoutForFailure,
}));

import { Route } from './$userId';

const USER_ID = '11111111-1111-1111-1111-111111111111';
const BASE_PATH = `/staff/staff-users/${USER_ID}`;

import { buildQueryResult } from '~/test-helpers/build-query-result';

const buildMutationResult = (overrides: Record<string, unknown> = {}) => ({
	mutate: vi.fn<(variables: StaffUserDetailsQueryVariables) => void>(),
	mutateAsync: vi.fn<MutateAsync>().mockResolvedValue(undefined),
	isPending: false,
	isError: false,
	isSuccess: false,
	...overrides,
});

import { renderRouteComponent } from '~/__tests__/support/render-route';

describe('staff user details route shell', () => {
	test('declares the staff-users i18n namespace', () => {
		expect(Route.options.staticData?.i18nNamespaces).toEqual(['staff-users']);
	});

	beforeEach(() => {
		vi.clearAllMocks();
		mocks.viewer = 'full';
		mocks.ownUserId = 'someone-else';
		mocks.pathname = `${BASE_PATH}/`;
		mocks.navigate.mockResolvedValue(undefined);
		mocks.shouldLogoutForFailure.mockReturnValue(false);
		mocks.useStaffUserDetailsQuery.mockReturnValue(
			buildQueryResult({
				data: {
					id: USER_ID,
				},
			}),
		);
		mocks.useStaffUserRolesQuery.mockReturnValue(
			buildQueryResult({
				data: {
					assignedRoles: [],
					maxRolesPerUser: 5,
				},
			}),
		);
		mocks.deleteMutateAsync.mockResolvedValue(undefined);
		mocks.useDeleteStaffUserMutation.mockReturnValue(
			buildMutationResult({ mutateAsync: mocks.deleteMutateAsync }),
		);
		mocks.useReactivateStaffUserMutation.mockReturnValue(buildMutationResult());
		mocks.useSuspendStaffUserMutation.mockReturnValue(buildMutationResult());
		mocks.toStaffUserDetails.mockReturnValue({
			id: USER_ID,
			email: 'owner@publyapp.local',
			firstName: 'Owner',
			lastName: 'User',
			avatarUrl: null,
			isFullAccess: true,
			canBeChanged: true,
			roles: ['Staff Owner'],
			status: 'Active',
			createdAt: new Date('2026-07-01T09:00:00Z'),
			updatedAt: new Date('2026-07-02T10:00:00Z'),
			displayName: 'Owner User',
		});
		mocks.toAssignedStaffRoles.mockReturnValue([]);
	});

	afterEach(() => {
		cleanup();
	});

	test.each([
		['someone-else', 'false'],
		[USER_ID, 'true'],
	])(
		'tells the tabs whether it is the own account (%s)',
		(ownUserId, expected) => {
			mocks.ownUserId = ownUserId;

			renderRouteComponent(Route);

			expect(
				screen
					.getByTestId('staff-user-details-outlet')
					.getAttribute('data-own'),
			).toBe(expected);
		},
	);

	test.each([
		['full', true, true],
		['limited', true, true],
		['limited', false, false],
		['readOnly', true, false],
	] as const)(
		'a %s viewer, the API says can be changed %s: the Edit link shows %s',
		(viewer, canBeChanged, shown) => {
			mocks.viewer = viewer;
			mocks.toStaffUserDetails.mockReturnValue({
				...mocks.toStaffUserDetails(undefined),
				canBeChanged,
			} as ReturnType<typeof toStaffUserDetails>);

			renderRouteComponent(Route);

			expect(screen.queryByRole('link', { name: 'Edit' }) !== null).toBe(shown);
		},
	);

	test('renders "No email address" fallback when email is empty', () => {
		mocks.toStaffUserDetails.mockReturnValue({
			id: USER_ID,
			email: '',
			firstName: 'Owner',
			lastName: 'User',
			avatarUrl: null,
			isFullAccess: true,
			canBeChanged: true,
			roles: ['Staff Owner'],
			status: 'Active',
			createdAt: new Date('2026-07-01T09:00:00Z'),
			updatedAt: new Date('2026-07-02T10:00:00Z'),
			displayName: 'Owner User',
		});

		renderRouteComponent(Route);

		const matches = screen.getAllByText('No email address');
		expect(matches).toHaveLength(1);
	});

	test('renders the detail page shell with identity, tab strip, and an outlet for the active tab', () => {
		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-user-details-page')).toBeTruthy();

		const page = within(screen.getByTestId('staff-user-details-page'));
		expect(page.getAllByText('Staff Owner')).toHaveLength(1);
		expect(page.getAllByText('Active')).toHaveLength(1);

		expect(
			screen.getByRole('link', { name: 'Back to staff users' }),
		).toBeTruthy();
		expect(screen.getByRole('heading', { name: 'Owner User' })).toBeTruthy();
		expect(screen.getByText('owner@publyapp.local')).toBeTruthy();
		expect(screen.getByText('Overview')).toBeTruthy();
		expect(screen.getByText('Permissions')).toBeTruthy();
		expect(screen.getByText('Activity')).toBeTruthy();
		expect(screen.getByText('Settings')).toBeTruthy();

		expect(screen.getByTestId('staff-user-details-outlet')).toBeTruthy();
	});

	test('renders the page (past the details-pending gate) while the roles query is still pending, and surfaces that pending state through context (r5-F6)', () => {
		mocks.useStaffUserRolesQuery.mockReturnValue(
			buildQueryResult({ data: undefined, isPending: true }),
		);

		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-user-details-page')).toBeTruthy();
		expect(
			screen.getByTestId('staff-user-details-outlet-roles-pending').textContent,
		).toBe('true');
	});

	test('surfaces roles resolved (non-pending) through context once the query succeeds', () => {
		renderRouteComponent(Route);

		expect(
			screen.getByTestId('staff-user-details-outlet-roles-pending').textContent,
		).toBe('false');
	});

	test('the context retry callback refetches the roles query, not the details query', () => {
		const rolesRefetch = vi
			.fn<() => Promise<void>>()
			.mockResolvedValue(undefined);
		mocks.useStaffUserRolesQuery.mockReturnValue(
			buildQueryResult({
				data: { assignedRoles: [], maxRolesPerUser: 5 },
				refetch: rolesRefetch,
			}),
		);

		renderRouteComponent(Route);
		fireEvent.click(screen.getByText('Retry roles'));

		expect(rolesRefetch).toHaveBeenCalledTimes(1);
	});

	test('each tab trigger renders as a real anchor with the deep-linkable href', () => {
		renderRouteComponent(Route);

		expect(
			(
				screen.getByRole('tab', { name: 'Overview' }) as HTMLAnchorElement
			).getAttribute('href'),
		).toBe(BASE_PATH);
		expect(
			(
				screen.getByRole('tab', { name: 'Permissions' }) as HTMLAnchorElement
			).getAttribute('href'),
		).toBe(`${BASE_PATH}/permissions`);
		expect(
			(
				screen.getByRole('tab', { name: 'Activity' }) as HTMLAnchorElement
			).getAttribute('href'),
		).toBe(`${BASE_PATH}/activity`);
		expect(
			(
				screen.getByRole('tab', { name: 'Settings' }) as HTMLAnchorElement
			).getAttribute('href'),
		).toBe(`${BASE_PATH}/settings`);
	});

	test('the Overview trigger is active on the bare detail route', () => {
		mocks.pathname = `${BASE_PATH}/`;

		renderRouteComponent(Route);

		expect(
			screen.getByRole('tab', { name: 'Overview' }).hasAttribute('data-active'),
		).toBe(true);
		expect(
			screen
				.getByRole('tab', { name: 'Permissions' })
				.hasAttribute('data-active'),
		).toBe(false);
	});

	test('the Permissions trigger is active when mounted at the permissions route, not Overview', () => {
		mocks.pathname = `${BASE_PATH}/permissions`;

		renderRouteComponent(Route);

		expect(
			screen
				.getByRole('tab', { name: 'Permissions' })
				.hasAttribute('data-active'),
		).toBe(true);
		expect(
			screen.getByRole('tab', { name: 'Overview' }).hasAttribute('data-active'),
		).toBe(false);
	});

	test('the Settings trigger is active when mounted at the settings route', () => {
		mocks.pathname = `${BASE_PATH}/settings`;

		renderRouteComponent(Route);

		expect(
			screen.getByRole('tab', { name: 'Settings' }).hasAttribute('data-active'),
		).toBe(true);
		expect(
			screen.getByRole('tab', { name: 'Overview' }).hasAttribute('data-active'),
		).toBe(false);
	});

	test('renders the not-found view for 400 malformed-id failures', () => {
		mocks.useStaffUserDetailsQuery.mockReturnValue(
			buildQueryResult({
				error: {
					status: 400,
					responseStatusCode: 400,
					title: 'Bad Request',
					detail: 'Invalid userId',
					translationKey: 'malformed-id',
				},
				isError: true,
			}),
		);

		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-user-details-not-found')).toBeTruthy();
		expect(screen.queryByTestId('logout-redirect')).toBeNull();
	});

	test('renders forbidden without logging out for 403 failures', () => {
		mocks.useStaffUserDetailsQuery.mockReturnValue(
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

	test('renders a local not found view for 404 failures', () => {
		mocks.useStaffUserDetailsQuery.mockReturnValue(
			buildQueryResult({
				error: {
					status: 404,
					responseStatusCode: 404,
					title: 'Not Found',
					detail: 'Missing user',
				},
				isError: true,
			}),
		);

		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-user-details-not-found')).toBeTruthy();
		expect(screen.queryByTestId('logout-redirect')).toBeNull();
	});

	test('uses logout redirect for 401 failures', () => {
		const error = {
			status: 401,
			responseStatusCode: 401,
			title: 'Unauthorized',
			detail: 'Session expired',
		};

		mocks.useStaffUserDetailsQuery.mockReturnValue(
			buildQueryResult({
				error,
				isError: true,
			}),
		);
		mocks.shouldLogoutForFailure.mockReturnValue(true);

		renderRouteComponent(Route);

		expect(screen.getByTestId('logout-redirect')).toBeTruthy();
	});

	test('uses logout redirect for 401 failures from the assigned roles query', () => {
		const error = {
			status: 401,
			responseStatusCode: 401,
			title: 'Unauthorized',
			detail: 'Session expired',
		};

		mocks.useStaffUserRolesQuery.mockReturnValue(
			buildQueryResult({
				error,
				isError: true,
			}),
		);
		mocks.shouldLogoutForFailure.mockReturnValue(true);

		renderRouteComponent(Route);

		expect(screen.getByTestId('logout-redirect')).toBeTruthy();
	});

	// (b) Suspend opens the suspend dialog; confirming calls suspendUser.mutateAsync
	// Suspend is triggered from the Danger-zone card in `$userId/index.tsx`
	// (rendered here by the Outlet stub via the shared overview context) — the
	// header no longer carries a Suspend control.
	test('ItShouldCallSuspendMutationWhenSuspendConfirmed', async () => {
		const suspendMutateAsync = vi
			.fn<MutateAsync>()
			.mockResolvedValue(undefined);
		mocks.useSuspendStaffUserMutation.mockReturnValue(
			buildMutationResult({ mutateAsync: suspendMutateAsync }),
		);

		renderRouteComponent(Route);

		const suspendButtons = screen.getAllByText('Suspend');
		fireEvent.click(suspendButtons[0]);

		const alertDialog = screen.getByRole('alertdialog', {
			name: 'Suspend staff member',
		});
		// Suspending is destructive: the confirm button stays red.
		expect(alertDialog.getAttribute('data-tone')).toBe('danger');
		const confirmButton = within(alertDialog).getByRole('button', {
			name: 'Suspend',
		});
		fireEvent.click(confirmButton);

		expect(suspendMutateAsync).toHaveBeenCalledWith({
			userId: USER_ID,
		});
		await vi.waitFor(() =>
			expect(mocks.queryClient.invalidateQueries).toHaveBeenCalled(),
		);
		expect(
			screen.queryByText('This staff user has been suspended.'),
		).toBeNull();
		expect(mocks.displayLocalMutationFailure).not.toHaveBeenCalled();
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});

	// (c) when status is suspended the control reads Reactivate and confirming calls reactivateUser.mutateAsync
	test('ItShouldCallReactivateMutationWhenReactivateConfirmed', () => {
		mocks.toStaffUserDetails.mockReturnValue({
			id: USER_ID,
			email: 'owner@publyapp.local',
			firstName: 'Owner',
			lastName: 'User',
			avatarUrl: null,
			isFullAccess: true,
			canBeChanged: true,
			roles: ['Staff Owner'],
			status: 'Suspended',
			createdAt: new Date('2026-07-01T09:00:00Z'),
			updatedAt: new Date('2026-07-02T10:00:00Z'),
			displayName: 'Owner User',
		});

		const reactivateMutateAsync = vi
			.fn<MutateAsync>()
			.mockResolvedValue(undefined);
		mocks.useReactivateStaffUserMutation.mockReturnValue(
			buildMutationResult({ mutateAsync: reactivateMutateAsync }),
		);

		renderRouteComponent(Route);

		const reactivateButtons = screen.getAllByText('Reactivate');
		fireEvent.click(reactivateButtons[0]);

		const alertDialog = screen.getByRole('alertdialog', {
			name: 'Reactivate staff member',
		});
		// Reactivating is not destructive: the confirm button is not red.
		expect(alertDialog.getAttribute('data-tone')).toBe('primary');
		const confirmButton = within(alertDialog).getByRole('button', {
			name: 'Reactivate',
		});
		fireEvent.click(confirmButton);

		expect(reactivateMutateAsync).toHaveBeenCalledWith({
			userId: USER_ID,
		});
	});

	// (e) confirming delete calls deleteUser.mutateAsync and then navigates
	// Delete is triggered from the Danger-zone card in `$userId/index.tsx`
	// (rendered here by the Outlet stub via the shared overview context) — the
	// header ⋯ menu no longer carries a Delete item.
	test('ItShouldCallDeleteMutationAndNavigateWhenDeleteConfirmed', async () => {
		const deleteMutateAsync = vi.fn<MutateAsync>().mockResolvedValue(undefined);
		mocks.useDeleteStaffUserMutation.mockReturnValue(
			buildMutationResult({ mutateAsync: deleteMutateAsync }),
		);

		renderRouteComponent(Route);

		fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

		const confirmField = screen.getByLabelText('Confirm delete');
		fireEvent.change(confirmField, { target: { value: 'supprimer' } });

		const alertDialog = screen.getByRole('alertdialog', {
			name: 'Delete staff member',
		});
		const confirmButton = within(alertDialog).getByRole('button', {
			name: 'Delete',
		});
		fireEvent.click(confirmButton);

		await vi.waitFor(() => {
			expect(deleteMutateAsync).toHaveBeenCalledWith({
				userId: USER_ID,
			});
		});
		await vi.waitFor(() => {
			expect(mocks.queryClient.removeQueries).toHaveBeenCalled();
			expect(mocks.queryClient.invalidateQueries).toHaveBeenCalled();
		});

		expect(mocks.queryClient.removeQueries).toHaveBeenCalledWith({
			queryKey: ['staff', 'staff-users', 'details'],
		});
		expect(mocks.queryClient.removeQueries).toHaveBeenCalledWith({
			queryKey: ['staff', 'staff-users', 'roles'],
		});
		expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({
			queryKey: ['staff', 'staff-users'],
		});
		expect(mocks.navigate).toHaveBeenCalledWith({
			to: '/staff/staff-users',
		});
		expect(mocks.navigate.mock.invocationCallOrder[0]).toBeLessThan(
			mocks.queryClient.removeQueries.mock.invocationCallOrder[0],
		);
		expect(mocks.navigate.mock.invocationCallOrder[0]).toBeLessThan(
			mocks.queryClient.invalidateQueries.mock.invocationCallOrder[0],
		);

		expect(screen.queryByTestId('staff-user-details-not-found')).toBeNull();
	});

	test('ItShouldKeepDeleteDisabledWhenTheWordIsTypedInTheOtherLanguage', () => {
		renderRouteComponent(Route);

		fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
		fireEvent.change(screen.getByLabelText('Confirm delete'), {
			target: { value: 'delete' },
		});

		const alertDialog = screen.getByRole('alertdialog', {
			name: 'Delete staff member',
		});
		const confirmButton = within(alertDialog).getByRole('button', {
			name: 'Delete',
		});
		expect(confirmButton.hasAttribute('disabled')).toBe(true);
	});

	test('ItShouldNotNavigateOrTouchCacheWhenDeleteFails', async () => {
		mocks.deleteMutateAsync.mockRejectedValue({ status: 500 });

		renderRouteComponent(Route);

		fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

		const confirmField = screen.getByLabelText('Confirm delete');
		fireEvent.change(confirmField, { target: { value: 'supprimer' } });

		const alertDialog = screen.getByRole('alertdialog', {
			name: 'Delete staff member',
		});
		const confirmButton = within(alertDialog).getByRole('button', {
			name: 'Delete',
		});
		fireEvent.click(confirmButton);

		await vi.waitFor(() => {
			expect(mocks.deleteMutateAsync).toHaveBeenCalledWith({
				userId: USER_ID,
			});
		});
		expect(screen.queryByRole('alert')).toBeNull();
		expect(mocks.displayLocalMutationFailure).not.toHaveBeenCalled();

		expect(mocks.navigate).not.toHaveBeenCalled();
		expect(mocks.queryClient.removeQueries).not.toHaveBeenCalled();
		expect(mocks.queryClient.invalidateQueries).not.toHaveBeenCalled();
	});
});
