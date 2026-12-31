import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
} from '@tanstack/react-router';
import type { AnyRouter } from '@tanstack/react-router';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
/** @vitest-environment jsdom */
/**
 * #1386: the staff ROLES list offers only Export in row-selection mode,
 * even though the API already ships `POST /staff/roles/bulk-delete`
 * (permission-gated, exposed by the kiota client).
 *
 * Why real-router (repo precedent `staff-users-bulk-routing.test.tsx` from
 * #1385, which this lane mirrors): the issue's complaint is about what the
 * ROUTE actually renders in selection mode. The production failure mode lives
 * in the seam between the page component, the shared `FloatingSelectionBar`,
 * and the toolbar children — a mocked page cannot see it.
 *
 * What is real here:
 *  - the REAL `roles` route object (same module identity, mounted via
 *    `.update()` the way `routeTree.gen` wires it), its real `component`;
 *  - a real `createRouter` + `createMemoryHistory`, so the route resolves and
 *    renders exactly as in production;
 *  - the real `useRowSelection` hook driving the page's selection state.
 *
 * What is faked: only the network-facing surface — the `~/lib/query/staff-roles`
 * hooks, mutation toasts, and i18n strings. The row-selection hook stays REAL
 * and unmocked (#1408 r1 mutations A/H — a selection id absent from `rows`
 * reaching the wire — are pinned in `_roles-bulk-actions.test.tsx`, the
 * exact seam where such an id arrives; faking one here would only exercise a
 * module-mock, since `pruneSelection` is called lexically inside the hook).
 * Nothing about the toolbar or the bulk-action flow is re-implemented.
 */
import {
	addChildrenOf,
	widenOptions,
} from '~/__tests__/support/preload-harness';

const ROLE_A = 'aaaaaaaa-1111-1111-1111-111111111111';
const LIST_ROUTE_PATH = '/staff/roles';

type StaffRolesQueryModule = typeof import('~/lib/query/staff-roles');
type MutationToastModule =
	typeof import('~/lib/mutation-feedback/mutation-toast');
type BulkDeleteRolesFn = ReturnType<
	StaffRolesQueryModule['useBulkDeleteStaffRolesMutation']
>['mutateAsync'];

const mocks = vi.hoisted(() => ({
	language: 'en',
	downloadFile: vi.fn<(file: { data: BlobPart }) => void>(),
	useStaffRolesQuery:
		vi.fn<
			(
				...args: Parameters<StaffRolesQueryModule['useStaffRolesQuery']>
			) => ReturnType<typeof settledQuery>
		>(),
	toStaffRoleRows: vi.fn<StaffRolesQueryModule['toStaffRoleRows']>(),
	useBulkDeleteMutation:
		vi.fn<() => { mutateAsync: BulkDeleteRolesFn; isPending: boolean }>(),
	bulkDelete: vi.fn<BulkDeleteRolesFn>(),
	invalidateStaffRoles: vi.fn<StaffRolesQueryModule['invalidateStaffRoles']>(),
	toastSuccess:
		vi.fn<MutationToastModule['toastLocalMutationResult']['success']>(),
	toastError: vi.fn<MutationToastModule['toastLocalMutationResult']['error']>(),
	displayLocalMutationFailure: vi
		.fn<MutationToastModule['displayLocalMutationFailure']>()
		.mockResolvedValue(undefined),
}));

vi.mock('~/utils/download-file', () => ({
	downloadFile: mocks.downloadFile,
	formatExportDateStamp: () => '2026-07-14',
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: mocks.displayLocalMutationFailure,
	toastLocalMutationResult: {
		success: mocks.toastSuccess,
		error: mocks.toastError,
	},
}));

vi.mock('~/lib/query/staff-roles', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-roles')>();

	return {
		...actual,
		invalidateStaffRoles: mocks.invalidateStaffRoles,
		toStaffRoleRows: mocks.toStaffRoleRows,
		useStaffRolesQuery: mocks.useStaffRolesQuery,
		useBulkDeleteStaffRolesMutation: mocks.useBulkDeleteMutation,
	};
});

// The export action pulls CSV machinery irrelevant to this suite; stubbed so
// the harness stays free of the export surface.
vi.mock('../_staff-list-team', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../_staff-list-team')>();
	return {
		...actual,
		useStaffTeamOverview: () => ({
			counts: { staff: 10, invitations: 10, roles: 7 },
			staff: [],
			invitations: [],
			roles: [],
		}),
	};
});

vi.mock('~/routes/authed/staff/staff-list-export-selected', () => ({
	StaffListExportSelectedAction: () => null,
	StaffListExportSelectedButton: () => null,
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => {
			const bare = key.includes(':')
				? (key.split(':').slice(1).join(':') ?? key)
				: key;
			const labels: TestLabelMap = {
				roles: 'Roles',
				'staff-roles-page-description': 'Manage staff roles',
				'new-role': 'New role',
				'search-roles': 'Search roles',
				role: 'Role',
				description: 'Description',
				members: 'Members',
				actions: 'Actions',
				'view-profile': 'View profile',
				'select-row-named': 'Select {{name}}',
				'list-select-row': 'Select {{name}}',
				'list-select-all': 'Select all rows',
				search: 'Search',
				'clear-selection': 'Clear selection',
				'more-actions': 'More actions',
				'export-selected': 'Export selected',
				'bulk-actions': 'Bulk actions',
				'bulk-delete': 'Delete selected',
				delete: 'Delete',
				confirm: 'Confirm',
				cancel: 'Cancel',
				'bulk-delete-roles-confirm':
					'Are you sure you want to delete {{count}} selected role(s)? Assigned members lose this role.',
			};

			return (labels[bare] ?? bare).replace(
				/\{\{(\w+)\}\}/g,
				(_, name: string) => {
					const value = options?.[name];
					if (typeof value === 'string' || typeof value === 'number') {
						return String(value);
					}
					return '';
				},
			);
		},
		i18n: { language: mocks.language },
	}),
}));

import type { TestLabelMap } from '~/lib/testing/test-label-map';
import { settledQuery } from '~/test-helpers/build-query-result';

import { Route as StaffRolesListRoute } from '../roles';

const staffRolesPayload = () => ({
	data: [
		{
			id: ROLE_A,
			name: 'Recruiter',
			description: 'Recruiter role',
			userAccountCount: 3,
		},
	],
	nextCursor: null,
});

/**
 * `createFileRoute(...)(options)` does not attach id/path/parent — the
 * generated `routeTree.gen.ts` does, with exactly this `.update()` call.
 * Same harness precedent as `staff-users-bulk-routing.test.tsx`.
 */
const mountRealRoute = <TRoute,>(
	route: TRoute,
	options: Record<string, unknown>,
): TRoute => {
	widenOptions<{ update: (options: Record<string, unknown>) => void }>(
		route,
	).update(options);

	return route;
};

import {
	destroyOpenHistories,
	registerOpenHistory,
} from '~/test-helpers/history-tracker';

vi.mock('~/lib/permissions/use-holds-all-staff-permissions', () => ({
	useHoldsAllStaffPermissions: () => true,
	useIsFullAccessStaff: () => true,
}));

const buildHarness = () => {
	const rootRoute = createRootRoute({
		staticData: { crumbs: 'shell' },
		component: () => <Outlet />,
	});
	const layoutRoute = createRoute({
		getParentRoute: () => rootRoute,
		id: '/_authed-layout',
		staticData: { crumbs: 'shell' },
		component: () => <Outlet />,
	});
	const listRoute = mountRealRoute(StaffRolesListRoute, {
		id: LIST_ROUTE_PATH,
		path: LIST_ROUTE_PATH,
		getParentRoute: () => layoutRoute,
	});

	const routeTree = addChildrenOf(rootRoute)([
		addChildrenOf(layoutRoute)([listRoute]),
	]);

	const history = createMemoryHistory({
		initialEntries: [LIST_ROUTE_PATH],
	});
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const router: AnyRouter = createRouter(
		widenOptions<Parameters<typeof createRouter>[0]>({
			routeTree,
			history,
			context: { queryClient },
		}),
	);

	return { router, history, queryClient };
};

const renderAtList = async () => {
	const harness = buildHarness();
	registerOpenHistory(harness.history);

	render(
		<QueryClientProvider client={harness.queryClient}>
			<RouterProvider router={harness.router} />
		</QueryClientProvider>,
	);
	await waitFor(() =>
		expect(screen.getByTestId('staff-roles-table')).toBeTruthy(),
	);
	await waitFor(() =>
		expect(screen.getAllByText('Recruiter').length).toBeGreaterThan(0),
	);

	return harness;
};

/**
 * Opens this page's bulk-action menu by its accessible name ("Bulk actions" —
 * here `aria-label` equals the visible label) and clicks the delete item once
 * settled. Deliberately NOT the shared `chooseBulkAction` helper: that helper
 * hardcodes the users list's "More actions"-over-"Bulk actions" mismatch
 * (#1400 owns fixing that file); this page must not replicate it.
 */
const openBulkActionsMenu = async () => {
	const trigger = await screen.findByRole('button', {
		name: 'Bulk actions',
		expanded: false,
	});

	fireEvent.click(trigger);
	await waitFor(() =>
		expect(
			trigger.getAttribute('aria-expanded'),
			'bulk menu did not open',
		).toBe('true'),
	);
	fireEvent.click(screen.getByRole('menuitem', { name: 'Delete selected' }));
};

describe('#1386 staff roles selection-mode bulk delete (real router)', () => {
	beforeEach(() => {
		vi.clearAllMocks();

		mocks.toStaffRoleRows.mockImplementation((items) =>
			(items ?? []).map((item) => ({
				id: item.id ?? '',
				name: item.name ?? '',
				description: null,
				userAccountCount: 3,
				isFullAccess: false,
				mayGive: true,
				icon: 'briefcase',
				iconTone: 'neutral',
			})),
		);
		mocks.useStaffRolesQuery.mockImplementation(() =>
			settledQuery(staffRolesPayload()),
		);
		mocks.useBulkDeleteMutation.mockReturnValue({
			mutateAsync: mocks.bulkDelete,
			isPending: false,
		});
		mocks.bulkDelete.mockResolvedValue({ succeededCount: 1, failedCount: 0 });
		mocks.invalidateStaffRoles.mockResolvedValue(undefined);
	});

	afterEach(() => {
		cleanup();
		destroyOpenHistories();
		vi.clearAllMocks();
		mocks.language = 'en';
	});

	test.each([
		['fr', ';'],
		['en', ','],
	])(
		'exports the roles with the separator of a %s interface',
		async (language, separator) => {
			mocks.language = language;
			await renderAtList();

			fireEvent.click(
				screen.getAllByRole('button', { name: 'list-export' })[0]!,
			);

			const data = mocks.downloadFile.mock.calls[0]?.[0].data;
			expect(typeof data === 'string' ? data.split('\r\n')[0] : '').toContain(
				separator,
			);
		},
	);

	// THE issue complaint: selection mode exposes only Export. The selection
	// toolbar must expose Delete selected too.
	test('selection mode exposes Delete selected, not only export', async () => {
		await renderAtList();

		fireEvent.click(screen.getByRole('checkbox', { name: 'Select Recruiter' }));

		await openBulkActionsMenu();

		// Reaching the confirm dialog proves the menu item rendered
		// unconditionally and was clickable.
		expect(await screen.findByText(/delete 1 selected role/)).toBeTruthy();
	});

	test('a confirmed delete drives the real route component into the bulk mutation', async () => {
		await renderAtList();

		fireEvent.click(screen.getByRole('checkbox', { name: 'Select Recruiter' }));

		await openBulkActionsMenu();

		// Destructive actions require confirmation before firing; the dialog
		// names the count and the consequence.
		expect(
			await screen.findByText(
				'Are you sure you want to delete 1 selected role(s)? Assigned members lose this role.',
			),
		).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

		await waitFor(() => expect(mocks.bulkDelete).toHaveBeenCalledOnce());
		expect(mocks.bulkDelete).toHaveBeenCalledWith({
			roleIds: [ROLE_A],
		});
		await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalledOnce());
	});

	test('typing a search draft outside selection mode behaves as before', async () => {
		await renderAtList();

		const searchBox = screen.getByTestId('staff-roles-table-search');
		fireEvent.change(searchBox, { target: { value: 'rec' } });

		expect((searchBox as HTMLInputElement).value).toBe('rec');
	});

	// Characterization guard (#820 review follow-up, mirrored here): entering
	// selection mode has always discarded an uncommitted table-search draft
	// (the search box is locked while rows are selected, so a live draft would
	// sit hidden until exit). The reset lives in the selection-change handler
	// rather than a render-side effect — these tests pin the observable
	// behavior through the real route so the relocation cannot silently drop
	// it.
	test('entering selection mode discards an uncommitted table-search draft', async () => {
		await renderAtList();

		const searchBox = screen.getByTestId('staff-roles-table-search');
		fireEvent.change(searchBox, { target: { value: 'recruiter' } });
		expect((searchBox as HTMLInputElement).value).toBe('recruiter');

		fireEvent.click(screen.getByRole('checkbox', { name: 'Select Recruiter' }));

		expect(
			await screen.findByRole('button', { name: 'Clear selection' }),
		).toBeTruthy();
		expect(
			(screen.getByTestId('staff-roles-table-search') as HTMLInputElement)
				.value,
		).toBe('');
	});
});
