/**
 * @vitest-environment jsdom
 */
/**
 * The assign drawer on the staff role users page, on a REAL router over a
 * memory history (not a mocked `navigate`): the phone's Back button closes the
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
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
	createBrowserHistoryAfterOnePage,
	pressBack,
	pressForward,
	wait,
	whereAmI,
} from '~/__tests__/support/browser-history';
import { widenOptions } from '~/__tests__/support/preload-harness';

const ROLE_ID = 'role-1';
const LIST_PATH = `/staff/roles/${ROLE_ID}/users`;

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
							onClick: () => {
								// The answer of a slow save arrives later.
								setTimeout(() => onOpenChange(false), 150);
							},
						},
						'Submit slowly',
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
};

const openAssign = async () => {
	fireEvent.click(screen.getByText('assign-staff-members'));
	return screen.findByTestId('assign-drawer');
};

const isDrawerShut = () => screen.queryByTestId('assign-drawer') === null;
const ON_LIST = { url: LIST_PATH, isOnPageBefore: false };

describe('the assign drawer closes on Back and keeps the list', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		cleanup();
		activeHistory?.destroy();
	});

	test('Back closes the drawer, and the search of the list stays', async () => {
		await renderList(`${LIST_PATH}?q=ann`);

		await openAssign();
		expect(window.location.search).toContain('assign=1');
		expect(window.location.search).toContain('q=ann');

		pressBack();

		await waitFor(() => expect(isDrawerShut()).toBe(true));
		expect(whereAmI()).toEqual({
			url: `${LIST_PATH}?q=ann`,
			isOnPageBefore: false,
		});
	});

	test('the Done button leaves no extra history step', async () => {
		await renderList();

		await openAssign();
		fireEvent.click(screen.getByText('Done'));
		await waitFor(() => expect(isDrawerShut()).toBe(true));

		pressBack();
		await waitFor(() => expect(screen.getByTestId('BEFORE')).toBeTruthy());
	});

	test('a link that carries the open state closes in place', async () => {
		await renderList(`${LIST_PATH}?assign=1`);

		expect(await screen.findByTestId('assign-drawer')).toBeTruthy();
		fireEvent.click(screen.getByText('Done'));
		await waitFor(() => expect(isDrawerShut()).toBe(true));

		expect(whereAmI()).toEqual(ON_LIST);
	});

	test('Back, Forward, then Done: closes without leaving the list', async () => {
		await renderList();

		await openAssign();
		pressBack();
		await waitFor(() => expect(isDrawerShut()).toBe(true));
		pressForward();
		await screen.findByTestId('assign-drawer');
		fireEvent.click(screen.getByText('Done'));
		await waitFor(() => expect(isDrawerShut()).toBe(true));

		await wait(60);
		expect(whereAmI()).toEqual(ON_LIST);
	});

	test('Back while a save is running: the late answer stays on the list', async () => {
		await renderList();

		await openAssign();
		fireEvent.click(screen.getByText('Submit slowly'));
		pressBack();
		await waitFor(() => expect(isDrawerShut()).toBe(true));

		await wait(300);
		expect(whereAmI()).toEqual(ON_LIST);
	});

	test('a search typed just before opening does not close the drawer', async () => {
		await renderList();

		fireEvent.click(screen.getByText('search'));
		await openAssign();

		await wait(300);
		expect(screen.getByTestId('assign-drawer')).toBeTruthy();
		expect(window.location.search).toContain('q=ann');
		expect(window.location.search).toContain('assign=1');
	});
});
