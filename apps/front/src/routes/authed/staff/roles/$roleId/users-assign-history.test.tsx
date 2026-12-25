/**
 * @vitest-environment jsdom
 */
/**
 * The assign drawer on the staff role users page, on a REAL router over
 * the real browser history in jsdom: the phone's Back button closes the
 * drawer and keeps the list. Only the data layer, the list chrome and the
 * drawer body are faked; the route and the page are the real ones.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	RouterProvider,
} from '@tanstack/react-router';
import type { AnyRouter } from '@tanstack/react-router';
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import {
	createBrowserHistoryAfterOnePage,
	wait,
} from '~/__tests__/support/browser-history';
import { describeDrawerBackCases } from '~/__tests__/support/drawer-back-cases';
import { widenOptions } from '~/__tests__/support/preload-harness';

const ROLE_ID = 'role-1';
const LIST_PATH = `/staff/roles/${ROLE_ID}/users`;
const saves = vi.hoisted((): Array<() => void> => []);

const queryResult = (data: unknown) => ({
	data,
	error: null,
	isPending: false,
	isError: false,
	isFetching: false,
	refetch: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
});

vi.mock('~/lib/query/staff-role-users', async (importOriginal) => ({
	...(await importOriginal<typeof import('~/lib/query/staff-role-users')>()),
	toStaffRoleUserRows: () => [],
	useStaffRoleUsersQuery: () => queryResult({ users: [], count: 0 }),
}));

vi.mock('~/lib/query/staff-roles', async (importOriginal) => ({
	...(await importOriginal<typeof import('~/lib/query/staff-roles')>()),
	toStaffRoleDetails: () => ({ id: ROLE_ID, name: 'Billing' }),
	useStaffRoleDetailsQuery: () => queryResult({ id: ROLE_ID }),
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => key,
		i18n: { language: 'en' },
	}),
}));

vi.mock('./_assign-permission', () => ({
	useCanAssignStaffRoleMembers: () => true,
}));

vi.mock('../../_staff-list-team', () => ({
	useStaffTeamOverview: () => ({
		counts: { staff: 1, invitations: 1, roles: 1 },
		staffCounts: null,
		invitationCounts: null,
		roles: [],
	}),
	buildStaffTeamPanelGroups: () => [],
}));

vi.mock('~/components/list/list-page', () => ({
	ListPage: ({
		newAction,
		onSearch,
	}: {
		newAction?: { label: string; onSelect: () => void };
		onSearch: (q: string) => void;
	}) =>
		createElement(
			'div',
			{ 'data-testid': 'staff-role-users-table' },
			createElement(
				'button',
				{ type: 'button', onClick: newAction?.onSelect },
				newAction?.label,
			),
			createElement(
				'button',
				{
					type: 'button',
					// The debounced write lands after the click, as a typed search does.
					onClick: () => {
						setTimeout(() => onSearch('ann'), 100);
					},
				},
				'search',
			),
		),
}));

vi.mock('./_assign-members-drawer', () => ({
	AssignMembersDrawer: ({
		isOpen,
		onOpenChange,
	}: {
		isOpen: boolean;
		onOpenChange: (isOpen: boolean) => void;
	}) =>
		isOpen
			? createElement(
					'div',
					{ 'data-testid': 'assign-drawer' },
					createElement(
						'button',
						{ type: 'button', onClick: () => onOpenChange(false) },
						'Done',
					),
					createElement(
						'button',
						{
							type: 'button',
							onClick: () => saves.push(() => onOpenChange(false)),
						},
						'Submit',
					),
				)
			: null,
}));

import { Route as UsersRoute } from './users';

const buildRouter = (initialUrl: string) => {
	const rootRoute = createRootRoute({
		staticData: { crumbs: 'shell' },
		component: () => <Outlet />,
	});

	UsersRoute.update(
		widenOptions<Parameters<typeof UsersRoute.update>[0]>({
			id: '/staff/roles/$roleId/users',
			path: '/staff/roles/$roleId/users',
			getParentRoute: () => rootRoute,
		}),
	);

	const stubRoute = (path: string, testId: string) =>
		createRoute({
			getParentRoute: () => rootRoute,
			path,
			staticData: { crumbs: 'shell' },
			component: () => <div data-testid={testId} />,
		});

	const routeTree = rootRoute.addChildren([
		UsersRoute,
		stubRoute('/before', 'BEFORE'),
		stubRoute('/staff/roles', 'stub-roles'),
		stubRoute('/staff/roles/$roleId', 'stub-role'),
		stubRoute('/staff/staff-users/$userId', 'stub-staff-user'),
	]);

	const history = createBrowserHistoryAfterOnePage(initialUrl);
	const router: AnyRouter = createRouter(
		widenOptions<Parameters<typeof createRouter>[0]>({ routeTree, history }),
	);

	return { router, history };
};

let activeHistory: { destroy: () => void } | undefined;

const renderList = async (initialUrl = LIST_PATH) => {
	const { router, history } = buildRouter(initialUrl);
	activeHistory = history;
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});

	render(
		<QueryClientProvider client={queryClient}>
			<RouterProvider router={router} />
		</QueryClientProvider>,
	);

	await screen.findByText('assign-staff-members');

	return router;
};

const openAssign = async () => {
	fireEvent.click(screen.getByText('assign-staff-members'));
	return screen.findByTestId('assign-drawer');
};

describe('the assign drawer and the Back button', () => {
	afterEach(() => {
		cleanup();
		activeHistory?.destroy();
		saves.length = 0;
	});

	describeDrawerBackCases({
		listPath: LIST_PATH,
		openSearch: 'assign=1',
		render: async (url) => void (await renderList(url)),
		open: openAssign,
		drawer: () => screen.queryByTestId('assign-drawer'),
		cancel: () => fireEvent.click(screen.getByText('Done')),
		save: async () => {
			fireEvent.click(screen.getByText('Submit'));
		},
		answer: () => act(() => saves.shift()?.()),
	});

	test('a search typed just before opening does not close the drawer nor move the page', async () => {
		const navigate = vi.spyOn(await renderList(), 'navigate');

		fireEvent.click(screen.getByText('search'));
		await openAssign();

		await wait(300);
		expect(screen.getByTestId('assign-drawer')).toBeTruthy();
		expect(window.location.search).toContain('q=ann');
		expect(window.location.search).toContain('assign=1');
		// The open, then the search.
		expect(navigate.mock.calls).toEqual([
			[expect.objectContaining({ resetScroll: false })],
			[expect.objectContaining({ resetScroll: false })],
		]);
	});
});
