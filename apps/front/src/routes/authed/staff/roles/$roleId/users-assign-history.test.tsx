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
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { widenOptions } from '~/__tests__/support/preload-harness';
import { pressBack } from '~/__tests__/support/press-back';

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
				{ type: 'button', onClick: () => onSearch('ann') },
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
		stubRoute('/staff/roles', 'stub-roles'),
		stubRoute('/staff/roles/$roleId', 'stub-role'),
		stubRoute('/staff/staff-users/$userId', 'stub-staff-user'),
	]);

	const history = createMemoryHistory({ initialEntries: [initialUrl] });
	const router: AnyRouter = createRouter(
		widenOptions<Parameters<typeof createRouter>[0]>({ routeTree, history }),
	);

	return { router, history };
};

const renderList = async (initialUrl = LIST_PATH) => {
	const { router, history } = buildRouter(initialUrl);
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});

	render(
		<QueryClientProvider client={queryClient}>
			<RouterProvider router={router} />
		</QueryClientProvider>,
	);

	await screen.findByText('assign-staff-members');

	return { history };
};

const searchOf = (href: string): URLSearchParams =>
	new URL(href, 'http://localhost').searchParams;

const openAssign = async () => {
	fireEvent.click(screen.getByText('assign-staff-members'));
	return screen.findByTestId('assign-drawer');
};

describe('the assign drawer closes on Back and keeps the list', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		cleanup();
	});

	test('Back closes the drawer, and the search of the list stays', async () => {
		const { history } = await renderList(`${LIST_PATH}?q=ann`);

		await openAssign();
		const opened = searchOf(history.location.href);
		expect(opened.get('assign')).toBe('1');
		expect(opened.get('q')).toBe('ann');

		pressBack(history);

		await waitFor(() =>
			expect(screen.queryByTestId('assign-drawer')).toBeNull(),
		);
		const params = searchOf(history.location.href);
		expect(params.has('assign')).toBe(false);
		expect(params.get('q')).toBe('ann');
		expect(screen.getByTestId('staff-role-users-table')).toBeTruthy();
	});

	test('the Done button leaves no extra history step', async () => {
		const { history } = await renderList();

		await openAssign();
		fireEvent.click(screen.getByText('Done'));

		await waitFor(() =>
			expect(screen.queryByTestId('assign-drawer')).toBeNull(),
		);
		expect(history.canGoBack()).toBe(false);
	});

	test('a link that carries the open state closes in place', async () => {
		const { history } = await renderList(`${LIST_PATH}?assign=1`);

		expect(await screen.findByTestId('assign-drawer')).toBeTruthy();
		fireEvent.click(screen.getByText('Done'));

		await waitFor(() =>
			expect(screen.queryByTestId('assign-drawer')).toBeNull(),
		);
		expect(history.location.pathname).toBe(LIST_PATH);
		expect(history.canGoBack()).toBe(false);
	});

	test('a list change under the open drawer keeps it open', async () => {
		const { history } = await renderList();

		await openAssign();
		fireEvent.click(screen.getByText('search'));

		await waitFor(() =>
			expect(searchOf(history.location.href).get('q')).toBe('ann'),
		);
		expect(searchOf(history.location.href).get('assign')).toBe('1');
		expect(screen.getByTestId('assign-drawer')).toBeTruthy();
	});
});
