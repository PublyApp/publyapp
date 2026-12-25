/**
 * @vitest-environment jsdom
 */
/**
 * The invite drawer on the tenant users list, on a REAL router over a memory
 * history (not a mocked `navigate`): the phone's Back button closes the drawer
 * and keeps the list. Only the data layer and the form inside the drawer are
 * faked; the route, the page and the unsaved-changes host are the real ones.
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
		stubRoute('/staff/tenants', 'stub-tenants'),
		stubRoute('/staff/tenants/$tenantId', 'stub-tenant-details'),
		stubRoute('/staff/tenants/$tenantId/edit', 'stub-tenant-edit'),
		stubRoute('/staff/tenants/$tenantId/roles', 'stub-tenant-roles'),
		stubRoute(
			'/staff/tenants/$tenantId/invitations',
			'stub-tenant-invitations',
		),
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

	await screen.findByTestId('staff-tenant-users-invite');

	return { history };
};

const searchOf = (href: string): URLSearchParams =>
	new URL(href, 'http://localhost').searchParams;

const openInvite = async () => {
	fireEvent.click(screen.getByTestId('staff-tenant-users-invite'));
	return screen.findByTestId('invite-drawer');
};

describe('the invite drawer closes on Back and keeps the list', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	afterEach(() => {
		cleanup();
	});

	test('Back closes the drawer, and the sort and page size of the list stay', async () => {
		const { history } = await renderList(`${LIST_PATH}?size=20`);

		await openInvite();
		expect(searchOf(history.location.href).get('invite')).toBe('1');

		pressBack(history);

		await waitFor(() =>
			expect(screen.queryByTestId('invite-drawer')).toBeNull(),
		);
		const params = searchOf(history.location.href);
		expect(params.has('invite')).toBe(false);
		expect(params.get('size')).toBe('20');
		expect(screen.getByTestId('staff-tenant-users-invite')).toBeTruthy();
	});

	test('Cancel leaves no extra history step', async () => {
		const { history } = await renderList();

		const drawer = await openInvite();
		fireEvent.click(drawer.querySelector('button') as Element);

		await waitFor(() =>
			expect(screen.queryByTestId('invite-drawer')).toBeNull(),
		);
		expect(history.canGoBack()).toBe(false);
	});

	test('a successful save closes without an extra history step', async () => {
		const { history } = await renderList();

		await openInvite();
		fireEvent.click(screen.getByText('Send invitation'));

		await waitFor(() =>
			expect(screen.queryByTestId('invite-drawer')).toBeNull(),
		);
		expect(history.canGoBack()).toBe(false);
	});

	test('a link that carries the open state closes in place', async () => {
		const { history } = await renderList(`${LIST_PATH}?invite=1`);

		expect(await screen.findByTestId('invite-drawer')).toBeTruthy();
		fireEvent.click(screen.getByText('Cancel'));

		await waitFor(() =>
			expect(screen.queryByTestId('invite-drawer')).toBeNull(),
		);
		expect(history.location.pathname).toBe(LIST_PATH);
		expect(history.canGoBack()).toBe(false);
	});

	test('Back with unsaved text asks first, and Stay keeps the drawer and the text', async () => {
		const { history } = await renderList();

		await openInvite();
		const email = screen.getByLabelText('Email');
		fireEvent.change(email, { target: { value: 'a@example.com' } });

		pressBack(history);

		expect(await screen.findByText('Leave without saving?')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'Stay' }));

		await waitFor(() =>
			expect(screen.queryByText('Leave without saving?')).toBeNull(),
		);
		expect(screen.getByTestId('invite-drawer')).toBeTruthy();
		expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe(
			'a@example.com',
		);
		expect(searchOf(history.location.href).get('invite')).toBe('1');

		pressBack(history);
		fireEvent.click(await screen.findByRole('button', { name: 'Leave page' }));

		await waitFor(() =>
			expect(screen.queryByTestId('invite-drawer')).toBeNull(),
		);
	});
});
