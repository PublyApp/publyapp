/** @vitest-environment jsdom */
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
import { afterEach, describe, expect, test, vi } from 'vitest';
/**
 * The role filter of the real invitations route: changing it from page 2 must
 * not send the page-2 cursor, and a legacy `?role=<name>` link is resolved to
 * the role id (URL replaced) or dropped. Same real-router harness as
 * `invitations-bulk-revoke-routing.test.tsx`; only the data hooks are faked.
 */
import {
	addChildrenOf,
	widenOptions,
} from '~/__tests__/support/preload-harness';
import type {
	invalidateStaffInvitations,
	StaffInvitationsQueryVariables,
	useBulkRevokeStaffInvitationsMutation,
	useResendStaffInvitationMutation,
	useRevokeStaffInvitationMutation,
} from '~/lib/query/staff-invitations';
import type { StaffRolesQueryVariables } from '~/lib/query/staff-roles';

const ROLE_WRITER = '11111111-1111-4111-8111-111111111111';
const ROLE_READER = '22222222-2222-4222-8222-222222222222';
const LIST_ROUTE_PATH = '/staff/invitations';

type ResendMutateAsync = ReturnType<
	typeof useResendStaffInvitationMutation
>['mutateAsync'];
type RevokeMutateAsync = ReturnType<
	typeof useRevokeStaffInvitationMutation
>['mutateAsync'];
type BulkRevokeMutateAsync = ReturnType<
	typeof useBulkRevokeStaffInvitationsMutation
>['mutateAsync'];

const mocks = vi.hoisted(() => ({
	useStaffInvitationsQuery:
		vi.fn<
			(
				variables: StaffInvitationsQueryVariables,
				options?: { enabled?: boolean },
			) => Record<string, unknown>
		>(),
	useStaffRolesQuery:
		vi.fn<(variables: StaffRolesQueryVariables) => Record<string, unknown>>(),
}));

vi.mock('~/lib/query/staff-roles', async (importOriginal) => ({
	...(await importOriginal<typeof import('~/lib/query/staff-roles')>()),
	staffRolesQueryOptions: {
		queryKey: () => ['staff-roles'],
		fetcher: () => Promise.resolve({}),
	},
	useStaffRolesQuery: mocks.useStaffRolesQuery,
}));

vi.mock('~/lib/query/staff-invitations', () => ({
	STAFF_INVITATIONS_QUERY_KEY: ['staff-invitations'],
	staffInvitationsQueryOptions: {
		queryKey: () => ['staff-invitations'],
		fetcher: () => Promise.resolve({}),
	},
	invalidateStaffInvitations: vi.fn<typeof invalidateStaffInvitations>(),
	useStaffInvitationsQuery: mocks.useStaffInvitationsQuery,
	useResendStaffInvitationMutation: () => ({
		mutateAsync: vi.fn<ResendMutateAsync>(),
		isPending: false,
	}),
	useRevokeStaffInvitationMutation: () => ({
		mutateAsync: vi.fn<RevokeMutateAsync>(),
		isPending: false,
	}),
	useBulkRevokeStaffInvitationsMutation: () => ({
		mutateAsync: vi.fn<BulkRevokeMutateAsync>(),
		isPending: false,
	}),
}));

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: () => false,
}));

vi.mock('../_staff-list-team', async (importOriginal) => {
	const actual = await importOriginal<typeof import('../_staff-list-team')>();
	return {
		...actual,
		useStaffTeamOverview: () => ({
			counts: { staff: 1, invitations: 1, roles: 2 },
			staffCounts: null,
			invitationCounts: null,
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
			if (key === 'list-filter-chip') {
				return `${String(options?.category)}: ${String(options?.value)}`;
			}
			const bare = key.includes(':') ? key.split(':').slice(1).join(':') : key;
			return bare.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
				String((options?.[name] as string | undefined) ?? ''),
			);
		},
		i18n: { language: 'en' },
	}),
}));

import { Route as InvitationsListRoute } from './index';

const payload = (nextCursor: string | null) => ({
	data: [
		{
			id: '33333333-3333-4333-8333-333333333333',
			email: 'writer@example.com',
			roleName: 'Writer',
			roleNames: ['Writer'],
			invitedByName: 'Alex',
			status: 'Pending',
			acceptedAt: null,
			createdAt: '2026-08-01T10:00:00Z',
			expiresAt: null,
		},
	],
	nextCursor,
	totalCount: 2,
	counts: {
		total: 2,
		roleCounts: [
			{ roleId: ROLE_WRITER, name: 'Writer', count: 1 },
			{ roleId: ROLE_READER, name: 'Reader', count: 1 },
		],
	},
});

import { settledQuery } from '~/test-helpers/build-query-result';
import {
	destroyOpenHistories,
	registerOpenHistory,
} from '~/test-helpers/history-tracker';

const ALL_ROLES = [
	{ id: ROLE_WRITER, name: 'Writer' },
	{ id: ROLE_READER, name: 'Reader' },
];
const rolesLoaded = (roles = ALL_ROLES) => ({
	data: { data: roles },
	status: 'success',
});
const rolesPending = { data: undefined, status: 'pending' };
const rolesFailed = { data: undefined, status: 'error' };

const mount = async (initialUrl: string) => {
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
	widenOptions<{ update: (options: Record<string, unknown>) => void }>(
		InvitationsListRoute,
	).update({
		id: LIST_ROUTE_PATH,
		path: LIST_ROUTE_PATH,
		getParentRoute: () => layoutRoute,
	});
	const routeTree = addChildrenOf(rootRoute)([
		addChildrenOf(layoutRoute)([InvitationsListRoute]),
	]);
	const history = createMemoryHistory({ initialEntries: [initialUrl] });
	registerOpenHistory(history);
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
	render(
		<QueryClientProvider client={queryClient}>
			<RouterProvider router={router} />
		</QueryClientProvider>,
	);
	await waitFor(() =>
		expect(screen.getByTestId('staff-invitations-table')).toBeTruthy(),
	);
	return { history, router };
};

const lastVariables = () =>
	mocks.useStaffInvitationsQuery.mock.calls.at(-1)?.[0] as {
		cursor?: string;
		roleId?: string;
	};

afterEach(() => {
	cleanup();
	destroyOpenHistories();
	mocks.useStaffInvitationsQuery.mockReset();
	mocks.useStaffRolesQuery.mockReset();
});

describe('invitations role filter (real route)', () => {
	test('changing the role from page 2 requests the first page, not the page-2 cursor', async () => {
		mocks.useStaffRolesQuery.mockReturnValue(rolesLoaded());
		mocks.useStaffInvitationsQuery.mockReturnValue(
			settledQuery(payload('cursor-2')),
		);
		const { history } = await mount(`${LIST_ROUTE_PATH}?size=25`);

		fireEvent.click(await screen.findByRole('button', { name: 'next-page' }));
		await waitFor(() => expect(lastVariables().cursor).toBe('cursor-2'));

		history.replace(`${LIST_ROUTE_PATH}?size=25&role=${ROLE_WRITER}`);

		await waitFor(() => expect(lastVariables().roleId).toBe(ROLE_WRITER));
		expect(lastVariables().cursor).toBeUndefined();
	});

	test('a legacy name resolves against the FULL roles list, even when the facet omits the role', async () => {
		mocks.useStaffRolesQuery.mockReturnValue(rolesLoaded());
		// A status filter narrowed the facet: Writer has no invitation in it.
		const narrowed = payload(null);
		narrowed.counts.roleCounts = [
			{ roleId: ROLE_READER, name: 'Reader', count: 1 },
		];
		mocks.useStaffInvitationsQuery.mockReturnValue(settledQuery(narrowed));
		const { history } = await mount(
			`${LIST_ROUTE_PATH}?status=accepted&role=writer`,
		);

		await waitFor(() => expect(history.location.search).toContain(ROLE_WRITER));
		await waitFor(() => expect(lastVariables().roleId).toBe(ROLE_WRITER));
	});

	test('a legacy name no role carries is dropped from the URL', async () => {
		mocks.useStaffRolesQuery.mockReturnValue(rolesLoaded());
		mocks.useStaffInvitationsQuery.mockReturnValue(settledQuery(payload(null)));
		const { history } = await mount(`${LIST_ROUTE_PATH}?role=Ghost`);

		await waitFor(() => expect(history.location.search).not.toContain('Ghost'));
		expect(lastVariables().roleId).toBeUndefined();
	});

	test('an id whose role is gone from the roles list is dropped, never left loading', async () => {
		const GONE = '99999999-9999-4999-8999-999999999999';
		mocks.useStaffRolesQuery.mockReturnValue(rolesLoaded());
		mocks.useStaffInvitationsQuery.mockReturnValue(settledQuery(payload(null)));
		const { history } = await mount(
			`${LIST_ROUTE_PATH}?role=${GONE},${ROLE_READER}`,
		);

		await waitFor(() => expect(history.location.search).not.toContain(GONE));
		expect(history.location.search).toContain(ROLE_READER);
		expect(screen.queryByText('roles: loading')).toBeNull();
	});

	test('holds the list while a legacy name is unresolved: no request, no unfiltered flash', async () => {
		mocks.useStaffRolesQuery.mockReturnValue(rolesPending);
		// The loader already cached the unfiltered first page.
		mocks.useStaffInvitationsQuery.mockReturnValue(settledQuery(payload(null)));
		await mount(`${LIST_ROUTE_PATH}?role=Writer`);

		const [, options] = mocks.useStaffInvitationsQuery.mock.calls.at(-1) as [
			unknown,
			{ enabled?: boolean },
		];
		expect(options.enabled).toBe(false);
		expect(screen.queryByText('writer@example.com')).toBeNull();
	});

	test('a valid id is labelled from the roles list even though the facet omits it', async () => {
		mocks.useStaffRolesQuery.mockReturnValue(rolesLoaded());
		const withoutReader = payload(null);
		withoutReader.counts.roleCounts = [
			{ roleId: ROLE_WRITER, name: 'Writer', count: 1 },
		];
		mocks.useStaffInvitationsQuery.mockReturnValue(settledQuery(withoutReader));
		await mount(`${LIST_ROUTE_PATH}?role=${ROLE_READER}`);

		await waitFor(() =>
			expect(screen.getAllByText('roles: Reader').length).toBeGreaterThan(0),
		);
	});

	test('when the roles lookup fails the ids are kept and labelled from the facet', async () => {
		mocks.useStaffRolesQuery.mockReturnValue(rolesFailed);
		mocks.useStaffInvitationsQuery.mockReturnValue(settledQuery(payload(null)));
		const { history } = await mount(`${LIST_ROUTE_PATH}?role=${ROLE_READER}`);

		await waitFor(() =>
			expect(screen.getAllByText('roles: Reader').length).toBeGreaterThan(0),
		);
		expect(history.location.search).toContain(ROLE_READER);
	});

	test('when the roles lookup fails an id absent from the facet is labelled unknown, not loading', async () => {
		mocks.useStaffRolesQuery.mockReturnValue(rolesFailed);
		const noFacet = payload(null);
		noFacet.counts.roleCounts = [];
		mocks.useStaffInvitationsQuery.mockReturnValue(settledQuery(noFacet));
		await mount(`${LIST_ROUTE_PATH}?role=${ROLE_READER}`);

		await waitFor(() =>
			expect(screen.getAllByText('roles: unknown-role').length).toBeGreaterThan(
				0,
			),
		);
	});

	test('when the roles lookup fails a legacy name resolves from the facet', async () => {
		mocks.useStaffRolesQuery.mockReturnValue(rolesFailed);
		mocks.useStaffInvitationsQuery.mockReturnValue(settledQuery(payload(null)));
		const { history } = await mount(`${LIST_ROUTE_PATH}?role=Writer`);

		await waitFor(() => expect(lastVariables().roleId).toBe(ROLE_WRITER));
		await waitFor(() => expect(history.location.search).toContain(ROLE_WRITER));
	});

	test('settle to rewrite window: the first render after the lookup settles already queries by id', async () => {
		mocks.useStaffRolesQuery.mockReturnValue(rolesPending);
		mocks.useStaffInvitationsQuery.mockReturnValue(settledQuery(payload(null)));
		const { history } = await mount(`${LIST_ROUTE_PATH}?role=writer`);
		expect(lastVariables().roleId).toBeUndefined();

		mocks.useStaffInvitationsQuery.mockClear();
		mocks.useStaffRolesQuery.mockReturnValue(rolesLoaded());
		// Re-render with the settled lookup (the URL still holds the name).
		history.replace(`${LIST_ROUTE_PATH}?role=writer&q=x`);

		// Every request made after the lookup settled carries the id, even
		// before the URL has been rewritten: no unfiltered request in between.
		const getCalls = () =>
			mocks.useStaffInvitationsQuery.mock.calls as [
				{ roleId?: string },
				{ enabled?: boolean },
			][];
		await waitFor(() =>
			expect(mocks.useStaffInvitationsQuery).toHaveBeenCalled(),
		);
		const enabledCalls = getCalls().filter(
			([, options]) => options.enabled !== false,
		);
		expect(enabledCalls.map(([variables]) => variables.roleId)).toEqual(
			enabledCalls.map(() => ROLE_WRITER),
		);
		await waitFor(() => expect(history.location.search).toContain(ROLE_WRITER));
	});
});
