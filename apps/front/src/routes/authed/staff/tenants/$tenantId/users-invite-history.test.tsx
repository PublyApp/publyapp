/**
 * @vitest-environment jsdom
 */
/**
 * The invite drawer on the tenant users list, on a REAL router over the real
 * browser history in jsdom (not a mocked `navigate`): the phone's Back button closes the drawer
 * and keeps the list. Only the data layer and the form inside the drawer are
 * faked (a send waits for its answer); the route, the page and the unsaved-changes host are the real ones.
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
import { afterEach, describe, vi } from 'vitest';
import { createBrowserHistoryAfterOnePage } from '~/__tests__/support/browser-history';
import { describeDrawerBackCases } from '~/__tests__/support/drawer-back-cases';
import { widenOptions } from '~/__tests__/support/preload-harness';

const TENANT_ID = '11111111-1111-1111-1111-111111111111';
const LIST_PATH = `/staff/tenants/${TENANT_ID}/users`;
const saves = vi.hoisted((): Array<() => void> => []);

vi.mock('~/lib/permissions/use-staff-rights', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/permissions/use-staff-rights')>();
	const { VIEWERS } = await import('~/__tests__/support/staff-viewer');
	return {
		...actual,
		useStaffRights: () => actual.toStaffRights(VIEWERS.full),
	};
});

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
						{ type: 'button', onClick: () => saves.push(onInvited) },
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

describe('the invite drawer and the Back button', () => {
	afterEach(() => {
		cleanup();
		activeHistory?.destroy();
		saves.length = 0;
	});

	describeDrawerBackCases({
		listPath: LIST_PATH,
		openSearch: 'invite=1',
		render: renderList,
		open: () => {
			fireEvent.click(screen.getByTestId('staff-tenant-users-invite'));
			return screen.findByTestId('invite-drawer');
		},
		drawer: () => screen.queryByTestId('invite-drawer'),
		cancel: () => fireEvent.click(screen.getByText('Cancel')),
		field: () => screen.getByLabelText('Email'),
		stayLabel: 'Stay',
		save: async () => {
			fireEvent.click(screen.getByText('Send invitation'));
		},
		answer: () => act(() => saves.shift()?.()),
	});
});
