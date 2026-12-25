/**
 * @vitest-environment jsdom
 */
/**
 * The invite drawer on the tenant users list, on a REAL router over the real
 * browser history in jsdom (not a mocked `navigate`): the phone's Back button closes the drawer
 * and keeps the list. Only the data layer and the form inside the drawer are
 * faked; the route, the page and the unsaved-changes host are the real ones.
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
	wait,
	whereAmI,
} from '~/__tests__/support/browser-history';
import { widenOptions } from '~/__tests__/support/preload-harness';

const TENANT_ID = '11111111-1111-1111-1111-111111111111';
const LIST_PATH = `/staff/tenants/${TENANT_ID}/users`;

vi.mock('~/lib/query/staff-tenant-users', async (importOriginal) => ({
	...(await importOriginal<typeof import('~/lib/query/staff-tenant-users')>()),
	toStaffTenantUserRows: () => [],
	useStaffTenantUsersQuery: () => ({
		data: { data: [], nextCursor: null },
		error: null,
		isPending: false,
		isError: false,
		isFetching: false,
		refetch: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
	}),
}));

vi.mock('~/lib/query/staff-tenants', async (importOriginal) => ({
	...(await importOriginal<typeof import('~/lib/query/staff-tenants')>()),
	toStaffTenantDetails: () => ({
		id: TENANT_ID,
		name: 'Acme Corporation',
		code: 'ACME',
		status: 'Active',
		usersCount: 0,
		maxUsers: 50,
		rolesCount: 2,
		logoUrl: null,
		createdAt: new Date('2026-07-01T09:00:00Z'),
		updatedAt: new Date('2026-07-02T10:00:00Z'),
	}),
	useStaffTenantDetailsQuery: () => ({
		data: { tenantId: TENANT_ID },
		error: null,
		isPending: false,
		isError: false,
		isFetching: false,
		refetch: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
	}),
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) =>
			({
				'unsaved-changes-dialog-title': 'Leave without saving?',
				'leave-page': 'Leave page',
				stay: 'Stay',
			})[key] ?? key,
		i18n: { language: 'en' },
	}),
}));

// The form inside the drawer is not under test: a field that reports itself
// dirty, a Cancel and a save are all the page and the host need from it.
vi.mock('./_invite-user-drawer', () => ({
	InviteTenantUserDrawer: ({
		isOpen,
		onRequestClose,
		onInvited,
		onDirtyChange,
	}: {
		isOpen: boolean;
		onRequestClose: () => void;
		onInvited: () => void;
		onDirtyChange: (isDirty: boolean) => void;
	}) =>
		isOpen
			? createElement(
					'div',
					{ 'data-testid': 'invite-drawer' },
					createElement('input', {
						'aria-label': 'Email',
						onChange: (event: { target: { value: string } }) =>
							onDirtyChange(event.target.value !== ''),
					}),
					createElement(
						'button',
						{ type: 'button', onClick: onRequestClose },
						'Cancel',
					),
					createElement(
						'button',
						{ type: 'button', onClick: onInvited },
						'Send invitation',
					),
					createElement(
						'button',
						{
							type: 'button',
							onClick: () => {
								// The answer of a slow save arrives later.
								setTimeout(onInvited, 250);
							},
						},
						'Send slowly',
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
			id: '/staff/tenants/$tenantId/users',
			path: '/staff/tenants/$tenantId/users',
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
		stubRoute('/staff/tenants', 'stub-tenants'),
		stubRoute('/staff/tenants/$tenantId', 'stub-tenant-details'),
		stubRoute('/staff/tenants/$tenantId/edit', 'stub-tenant-edit'),
		stubRoute('/staff/tenants/$tenantId/roles', 'stub-tenant-roles'),
		stubRoute(
			'/staff/tenants/$tenantId/invitations',
			'stub-tenant-invitations',
		),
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

	await screen.findByTestId('staff-tenant-users-invite');
};

const openInvite = async () => {
	fireEvent.click(screen.getByTestId('staff-tenant-users-invite'));
	return screen.findByTestId('invite-drawer');
};

const typeEmail = () =>
	fireEvent.change(screen.getByLabelText('Email'), {
		target: { value: 'a@example.com' },
	});

const isDrawerShut = () => screen.queryByTestId('invite-drawer') === null;
const ON_LIST = { url: LIST_PATH, isOnPageBefore: false };

describe('the invite drawer closes on Back and keeps the list', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		cleanup();
		activeHistory?.destroy();
	});

	test('Back closes the drawer, and the page size of the list stays', async () => {
		await renderList(`${LIST_PATH}?size=20`);

		await openInvite();
		expect(window.location.search).toContain('invite=1');

		pressBack();

		await waitFor(() => expect(isDrawerShut()).toBe(true));
		expect(whereAmI()).toEqual({
			url: `${LIST_PATH}?size=20`,
			isOnPageBefore: false,
		});
	});

	test('Cancel leaves no extra history step', async () => {
		await renderList();

		const drawer = await openInvite();
		fireEvent.click(drawer.querySelector('button') as Element);
		await waitFor(() => expect(isDrawerShut()).toBe(true));

		pressBack();
		await waitFor(() => expect(screen.getByTestId('BEFORE')).toBeTruthy());
	});

	test('a successful save closes without an extra history step', async () => {
		await renderList();

		await openInvite();
		fireEvent.click(screen.getByText('Send invitation'));
		await waitFor(() => expect(isDrawerShut()).toBe(true));

		pressBack();
		await waitFor(() => expect(screen.getByTestId('BEFORE')).toBeTruthy());
	});

	test('a link that carries the open state closes in place', async () => {
		await renderList(`${LIST_PATH}?invite=1`);

		expect(await screen.findByTestId('invite-drawer')).toBeTruthy();
		fireEvent.click(screen.getByText('Cancel'));
		await waitFor(() => expect(isDrawerShut()).toBe(true));

		expect(whereAmI()).toEqual(ON_LIST);
	});

	test('Back with unsaved text asks first, and Stay keeps the drawer and the text', async () => {
		await renderList();

		await openInvite();
		typeEmail();
		pressBack();

		expect(await screen.findByText('Leave without saving?')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'Stay' }));

		await waitFor(() =>
			expect(screen.queryByText('Leave without saving?')).toBeNull(),
		);
		expect(screen.getByTestId('invite-drawer')).toBeTruthy();
		expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe(
			'a@example.com',
		);
		await waitFor(() => expect(window.location.search).toContain('invite=1'));

		pressBack();
		fireEvent.click(await screen.findByRole('button', { name: 'Leave page' }));

		await waitFor(() => expect(isDrawerShut()).toBe(true));
		expect(whereAmI()).toEqual(ON_LIST);
	});

	test('Back while a save is running: the late answer stays on the list', async () => {
		await renderList();

		await openInvite();
		fireEvent.click(screen.getByText('Send slowly'));
		pressBack();
		await waitFor(() => expect(isDrawerShut()).toBe(true));

		await wait(400);
		expect(whereAmI()).toEqual(ON_LIST);
	});

	test('Back, Leave, then the late answer of a save: still on the list', async () => {
		await renderList();

		await openInvite();
		typeEmail();
		fireEvent.click(screen.getByText('Send slowly'));
		pressBack();
		fireEvent.click(await screen.findByRole('button', { name: 'Leave page' }));
		await waitFor(() => expect(isDrawerShut()).toBe(true));

		await wait(400);
		expect(whereAmI()).toEqual(ON_LIST);
	});

	test('the save ends while the discard prompt is still open: the list stays', async () => {
		await renderList();

		await openInvite();
		typeEmail();
		fireEvent.click(screen.getByText('Send slowly'));
		pressBack();
		await screen.findByText('Leave without saving?');

		await wait(450);
		expect(whereAmI()).toEqual(ON_LIST);
	});
});
