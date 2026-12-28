/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from '@testing-library/react';
import type { JSX, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
	StaffTenantRoleMemberRow,
	toStaffTenantRoleDetails,
	toStaffTenantRoleMemberRows,
	useStaffTenantRoleDetailsQuery,
	useStaffTenantRoleMembersQuery,
} from '~/lib/query/staff-tenant-roles';
import type {
	toStaffTenantDetails,
	useStaffTenantDetailsQuery,
} from '~/lib/query/staff-tenants';
import type { TestLabelMap } from '~/lib/testing/test-label-map';
import { stubHookResult } from '~/test-helpers/stub-hook-result';
import { stubWindowWidth } from '~/test-helpers/stub-window-width';

const mocks = vi.hoisted(() => ({
	navigate: vi.fn<(options: Record<string, unknown>) => Promise<void>>(),
	search: {},
	useStaffTenantDetailsQuery: vi.fn<typeof useStaffTenantDetailsQuery>(),
	toStaffTenantDetails: vi.fn<typeof toStaffTenantDetails>(),
	useStaffTenantRoleDetailsQuery:
		vi.fn<typeof useStaffTenantRoleDetailsQuery>(),
	toStaffTenantRoleDetails: vi.fn<typeof toStaffTenantRoleDetails>(),
	useStaffTenantRoleMembersQuery:
		vi.fn<typeof useStaffTenantRoleMembersQuery>(),
	toStaffTenantRoleMemberRows: vi.fn<typeof toStaffTenantRoleMemberRows>(),
	shouldLogoutForFailure: vi.fn<(error: unknown) => boolean>(() => false),
	drawerIsOpen: false,
	drawerOnOpenChange: (_isOpen: boolean) => {},
}));

vi.mock('@tanstack/react-router', () => ({
	useRouter: () => ({ invalidate: vi.fn<() => void>() }),
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useNavigate: () => mocks.navigate,
		useParams: () => ({
			tenantId: '11111111-1111-1111-1111-111111111111',
			roleId: '22222222-2222-2222-2222-222222222222',
		}),
		useSearch: () => mocks.search,
	}),
	Link: ({
		children,
		to,
		params,
		...props
	}: {
		children: ReactNode;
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

const TRANSLATIONS: TestLabelMap = {
	role: 'Role',
	access: 'Access',
	members: 'Members',
	'list-column-member': 'Member',
	'member-since': 'Member since',
	status: 'Status',
	'staff-tenant-roles:other-roles': 'Other roles',
	'staff-tenant-roles:no-other-roles': 'No other roles',
	'full-access': 'Full access',
	'standard-access': 'No full access',
	'status-active': 'Active',
	'status-suspended': 'Suspended',
	'status-globally-suspended': 'Globally suspended',
	'staff-tenant-roles:role-sections': 'Role sections',
	'assign-members': 'Assign members',
	'role-members-tab-description': 'People currently assigned to this role.',
	'role-members-table-aria-label': 'Role members',
	'role-members-empty-title': 'No members assigned yet',
	'role-members-empty-description':
		'Use "Assign members" to add people to this role.',
	'search-tenant-members': 'Search members by name or email…',
	'no-description-provided': 'No description provided.',
	'loading-tenant-role': 'Loading tenant role…',
	'error-500-code': '500 — Server Error',
	'error-404-code': '404 — Not Found',
	'tenant-role-not-found-title': 'Tenant role not found',
	'tenant-role-not-found-description': 'This tenant role could not be found.',
	'tenant-role-payload-empty': 'The tenant role payload was empty.',
	'unable-to-load-tenant-role': 'Unable to load this tenant role',
	'tenant-role-load-error-description':
		'There was a problem loading this tenant role.',
	'tenant-details-error-title': 'Unable to load this tenant',
	'tenant-response-incomplete': 'The tenant response was incomplete.',
	'back-to-tenants': 'Back to tenants',
	'try-again': 'Try again',
	retry: 'Retry',
	'list-error-default-description': 'Something went wrong loading this list.',
	'list-unavailable-title': 'List unavailable',
	'list-empty-title': 'Nothing here',
	'list-empty-default-description': 'Nothing to show yet.',
	'list-no-match-title': 'No matches',
	'list-no-match-default-description': 'Try a different search.',
	'rows-per-page': 'Rows per page',
	'page-n': 'Page {{page}}',
	'previous-page': 'Previous page',
	'next-page': 'Next page',
	search: 'Search',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) => {
			let text = TRANSLATIONS[key] ?? key;
			if (!options) {
				return text;
			}
			for (const [optionKey, value] of Object.entries(options)) {
				text = text.replaceAll(`{{${optionKey}}}`, String(value));
			}
			return text;
		},
		i18n: { language: 'en' },
	}),
}));

vi.mock('~/components/error-views/LogoutRedirect', () => ({
	LogoutRedirect: () => <div data-testid="logout-redirect">logout</div>,
}));

vi.mock('~/components/error-views/View403', () => ({
	View403: () => <div data-testid="forbidden-view">forbidden</div>,
}));

vi.mock('~/lib/query/staff-tenants', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-tenants')>();
	return {
		...actual,
		useStaffTenantDetailsQuery: mocks.useStaffTenantDetailsQuery,
		toStaffTenantDetails: mocks.toStaffTenantDetails,
	};
});

vi.mock('~/lib/query/staff-tenant-roles', () => ({
	// The route's query spec reads the factory object; this suite never runs
	// the loader, so the stub stays inert.
	staffTenantRolesApi: { details: {}, members: {} },
	useStaffTenantRoleDetailsQuery: mocks.useStaffTenantRoleDetailsQuery,
	toStaffTenantRoleDetails: mocks.toStaffTenantRoleDetails,
	useStaffTenantRoleMembersQuery: mocks.useStaffTenantRoleMembersQuery,
	toStaffTenantRoleMemberRows: mocks.toStaffTenantRoleMemberRows,
}));

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.shouldLogoutForFailure,
}));

vi.mock('./_assign-members-drawer', () => ({
	AssignMembersDrawer: ({
		isOpen,
		onOpenChange,
	}: {
		isOpen: boolean;
		onOpenChange: (isOpen: boolean) => void;
	}) => {
		mocks.drawerIsOpen = isOpen;
		mocks.drawerOnOpenChange = onOpenChange;
		if (isOpen) {
			return <div data-testid="assign-drawer-open" />;
		}
		return null;
	},
}));

import {
	renderRouteComponent,
	routeComponent,
} from '~/__tests__/support/render-route';
import { buildQueryResult } from '~/test-helpers/build-query-result';

import {
	makeRoleMemberColumns,
	parseRoleMembersSearchParams,
	serializeRoleMembersSearchParams,
	Route,
} from './users';

const TENANT_ID = '11111111-1111-1111-1111-111111111111';
const ROLE_ID = '22222222-2222-2222-2222-222222222222';

const TENANT = {
	id: TENANT_ID,
	name: 'Acme Corporation',
	code: 'ACME',
	status: 'Active',
	logoUrl: null,
	usersCount: 12,
	maxUsers: 50,
	ownersCount: 1,
	pendingInvitationsCount: 0,
	expiringSoonInvitationsCount: 0,
	rolesCount: 3,
	legalName: null,
	description: null,
	websiteUrl: null,
	billingEmail: null,
	supportEmail: null,
	defaultLocale: null,
	timezone: null,
	notes: null,
	lastActivityAt: null,
	createdAt: new Date('2026-01-01T00:00:00Z'),
	updatedAt: null,
};

const ROLE = {
	id: ROLE_ID,
	name: 'Approvers',
	description: 'Can review approvals',
	icon: null,
	tone: null,
	isDefault: false,
	isFullAccess: false,
	userAccountCount: 4,
	createdAt: null,
	updatedAt: null,
};

/** Row identity contract (step4b-review MAJOR 4): `id` (user_account_id) and
 * `userId` (the global user id) are DELIBERATELY distinct literal strings so
 * an assertion on link href actually proves which one is used — a fixture
 * that conflates them would let a regression back to `id` pass silently. */
const MEMBER_ROWS: StaffTenantRoleMemberRow[] = [
	{
		id: 'account-1',
		userId: 'user-1',
		email: 'ada@example.com',
		firstName: 'Ada',
		lastName: 'Lovelace',
		avatarUrl: null,
		status: 'Active',
		isFullAccess: true,
		otherRoles: [
			{ id: 'role-1', name: 'Editors' },
			{ id: 'role-2', name: 'Publishers' },
			{ id: 'role-3', name: 'Reviewers' },
		],
		joinedAt: new Date('2026-02-03T04:05:06Z'),
		displayName: 'Ada Lovelace',
	},
	{
		id: 'account-2',
		userId: 'user-2',
		email: 'grace@example.com',
		firstName: 'Grace',
		lastName: 'Hopper',
		avatarUrl: null,
		status: 'Suspended',
		isFullAccess: false,
		otherRoles: [],
		joinedAt: null,
		displayName: 'Grace Hopper',
	},
];

const buildMembersQueryResult = (overrides: Record<string, unknown> = {}) =>
	stubHookResult<typeof useStaffTenantRoleMembersQuery>(
		buildQueryResult({
			data: { users: MEMBER_ROWS, count: MEMBER_ROWS.length },
			...overrides,
		}),
	);

beforeEach(() => {
	vi.clearAllMocks();
	// clearAllMocks keeps implementations, so the escape-hatch tests that
	// force a logout verdict would otherwise leak into later tests once the
	// fatal-error gate stopped short-circuiting on the raw query error flag.
	mocks.shouldLogoutForFailure.mockReturnValue(false);
	mocks.search = {};
	mocks.useStaffTenantDetailsQuery.mockReturnValue(
		stubHookResult<typeof useStaffTenantDetailsQuery>({
			data: TENANT,
			isPending: false,
			isError: false,
			refetch: vi.fn<() => Promise<void>>(),
		}),
	);
	mocks.toStaffTenantDetails.mockReturnValue(TENANT);
	mocks.useStaffTenantRoleDetailsQuery.mockReturnValue(
		stubHookResult<typeof useStaffTenantRoleDetailsQuery>({
			data: ROLE,
			isPending: false,
			isError: false,
			refetch: vi.fn<() => Promise<void>>(),
		}),
	);
	mocks.toStaffTenantRoleDetails.mockReturnValue(ROLE);
	mocks.useStaffTenantRoleMembersQuery.mockReturnValue(
		buildMembersQueryResult(),
	);
	mocks.toStaffTenantRoleMemberRows.mockReturnValue(MEMBER_ROWS);
});

afterEach(() => {
	cleanup();
});

describe('parseRoleMembersSearchParams', () => {
	test('round-trips the assign flag as the number 1 alongside table state', () => {
		expect(parseRoleMembersSearchParams({ assign: 1 })).toEqual({
			q: undefined,
			sortId: undefined,
			sortOrder: undefined,
			cursor: undefined,
			size: undefined,
			assign: 1,
		});
		expect(parseRoleMembersSearchParams({ assign: '1' }).assign).toBe(1);
		expect(parseRoleMembersSearchParams({}).assign).toBeUndefined();
		expect(
			parseRoleMembersSearchParams({ assign: 'nonsense' }).assign,
		).toBeUndefined();
	});

	test('parses table state alongside the assign flag', () => {
		expect(
			parseRoleMembersSearchParams({
				q: 'ada',
				sort_id: 'email',
				sort_order: 'asc',
				size: 50,
				assign: 1,
			}),
		).toEqual({
			q: 'ada',
			sortId: 'email',
			sortOrder: 'asc',
			cursor: undefined,
			size: 50,
			assign: 1,
		});
	});
});

describe('serializeRoleMembersSearchParams', () => {
	test('serializes table state to snake_case and keeps the assign flag as a number', () => {
		expect(
			serializeRoleMembersSearchParams({
				q: 'ada',
				sortId: 'email',
				sortOrder: 'asc',
				size: 50,
				assign: 1,
			}),
		).toEqual({
			q: 'ada',
			sort_id: 'email',
			sort_order: 'asc',
			size: 50,
			assign: 1,
		});
	});

	test('omits the assign key when undefined', () => {
		expect(serializeRoleMembersSearchParams({ assign: undefined })).toEqual({
			assign: undefined,
		});
	});
});

describe('StaffTenantRoleMembersPage', () => {
	test('declares the role feature namespace', () => {
		expect(Route.options.staticData?.i18nNamespaces).toEqual([
			'staff-tenant-roles',
		]);
	});

	test('renders the role identity, member count, and tabs', () => {
		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-tenant-role-members-page')).toBeTruthy();
		expect(screen.getByText('Approvers')).toBeTruthy();
		expect(screen.getByText('Can review approvals')).toBeTruthy();
		expect(screen.getAllByText('4').length).toBeGreaterThan(0);
		expect(screen.getByText('Role', { selector: 'a' })).toBeTruthy();
	});

	test('opens the assign-members drawer via the URL-backed ?assign=1 flag', () => {
		renderRouteComponent(Route);

		expect(mocks.drawerIsOpen).toBe(false);

		fireEvent.click(screen.getByText('Assign members'));

		expect(mocks.navigate).toHaveBeenCalledTimes(1);
		const call = mocks.navigate.mock.calls[0]?.[0] as {
			search: (previous: { assign?: 1 }) => Record<string, unknown>;
			replace: boolean;
		};
		expect(call.search({})).toEqual({ assign: 1 });
		expect(call.replace).toBe(true);
	});

	test('renders the drawer open when the URL already carries ?assign=1', () => {
		mocks.search = { assign: 1 };
		renderRouteComponent(Route);

		expect(mocks.drawerIsOpen).toBe(true);
		expect(screen.getByTestId('assign-drawer-open')).toBeTruthy();
	});

	test('renders the loading state while the tenant query is pending', () => {
		mocks.useStaffTenantDetailsQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantDetailsQuery>({
				data: undefined,
				isPending: true,
				isError: false,
				refetch: vi.fn<() => Promise<void>>(),
			}),
		);

		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-tenant-details-loading')).toBeTruthy();
	});

	test('renders the not-found view when the role payload is empty', () => {
		mocks.toStaffTenantRoleDetails.mockReturnValue(null);

		renderRouteComponent(Route);

		expect(
			screen.getByTestId('staff-tenant-role-members-not-found'),
		).toBeTruthy();
	});

	test('redirects to logout when the tenant query fails with a session error', () => {
		mocks.useStaffTenantDetailsQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantDetailsQuery>({
				data: undefined,
				isPending: false,
				isError: true,
				error: new Error('session expired'),
				refetch: vi.fn<() => Promise<void>>(),
			}),
		);
		mocks.shouldLogoutForFailure.mockReturnValue(true);

		renderRouteComponent(Route);

		expect(screen.getByTestId('logout-redirect')).toBeTruthy();
	});

	test('fetches members scoped to the tenant and role once the role is loaded', () => {
		renderRouteComponent(Route);

		expect(mocks.useStaffTenantRoleMembersQuery).toHaveBeenCalled();
		const [variables, options] =
			mocks.useStaffTenantRoleMembersQuery.mock.calls[0];
		expect(variables).toMatchObject({
			tenantId: TENANT_ID,
			roleId: ROLE_ID,
		});
		expect(options?.enabled).toBe(true);
	});
});

// Genuine roster rendering — uses the REAL DataTable, PersonAvatar, and
// StatusPill (not mocked), so these tests exercise the actual row/column
// wiring, not just that a mock was invoked (step4b-review MAJOR 7).
describe('StaffTenantRoleMembersPage — roster rendering', () => {
	test('renders a real members roster table instead of the removed placeholder', () => {
		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-tenant-role-members-table')).toBeTruthy();
		expect(
			screen.queryByTestId('staff-tenant-role-members-list-unavailable'),
		).toBeNull();
	});

	test('renders each member row with name, email, access, and status', () => {
		renderRouteComponent(Route);

		expect(screen.getByText('Ada Lovelace')).toBeTruthy();
		expect(screen.getByText('ada@example.com')).toBeTruthy();
		expect(screen.getByText('Full access')).toBeTruthy();
		expect(screen.getAllByText('Active').length).toBeGreaterThan(0);

		expect(screen.getByText('Grace Hopper')).toBeTruthy();
		expect(screen.getByText('grace@example.com')).toBeTruthy();
		expect(screen.getByText('No full access')).toBeTruthy();
		expect(screen.getByText('Suspended')).toBeTruthy();
	});

	// step4b-review MAJOR 4: the roster's `id` is the user_account_id, but the
	// name link must resolve the GLOBAL user id — a regression back to `id`
	// would 404 in production.
	test('links each row name to the global-user-id detail route, not the user_account_id', () => {
		renderRouteComponent(Route);

		const adaLink = screen.getByText('Ada Lovelace').closest('a');
		expect(adaLink?.getAttribute('href')).toBe(
			`/staff/tenants/${TENANT_ID}/users/user-1`,
		);

		const graceLink = screen.getByText('Grace Hopper').closest('a');
		expect(graceLink?.getAttribute('href')).toBe(
			`/staff/tenants/${TENANT_ID}/users/user-2`,
		);
	});

	test('renders the genuine empty state when the role has no members, distinct from the removed unavailable state', () => {
		mocks.useStaffTenantRoleMembersQuery.mockReturnValue(
			buildMembersQueryResult({ data: { users: [], count: 0 } }),
		);
		mocks.toStaffTenantRoleMemberRows.mockReturnValue([]);

		renderRouteComponent(Route);

		expect(
			screen.getByTestId('staff-tenant-role-members-table-empty'),
		).toBeTruthy();
		expect(screen.getByText('No members assigned yet')).toBeTruthy();
		expect(
			screen.queryByTestId('staff-tenant-role-members-list-unavailable'),
		).toBeNull();
	});

	test('renders the no-match state when a search is active and no rows match', () => {
		mocks.search = { q: 'nobody' };
		mocks.useStaffTenantRoleMembersQuery.mockReturnValue(
			buildMembersQueryResult({ data: { users: [], count: 0 } }),
		);
		mocks.toStaffTenantRoleMemberRows.mockReturnValue([]);

		renderRouteComponent(Route);

		expect(
			screen.getByTestId('staff-tenant-role-members-table-no-match'),
		).toBeTruthy();
		expect(screen.getByText('list-no-match-search')).toBeTruthy();
	});

	test('renders the error state with a retry action when the members query fails', () => {
		const refetch = vi.fn<() => Promise<void>>();
		mocks.useStaffTenantRoleMembersQuery.mockReturnValue(
			buildMembersQueryResult({
				data: undefined,
				isError: true,
				error: new Error('boom'),
				refetch,
			}),
		);
		mocks.toStaffTenantRoleMemberRows.mockReturnValue([]);

		renderRouteComponent(Route);

		expect(
			screen.getByTestId('staff-tenant-role-members-table-error'),
		).toBeTruthy();

		fireEvent.click(screen.getByText(/retry/i));
		expect(refetch).toHaveBeenCalledTimes(1);
	});

	test('typing in the search box calls navigate with the committed q after debounce', async () => {
		vi.useFakeTimers();
		renderRouteComponent(Route);

		const searchInput = screen.getByPlaceholderText(
			'Search members by name or email…',
		);
		fireEvent.change(searchInput, { target: { value: 'ada' } });

		await vi.advanceTimersByTimeAsync(400);

		expect(mocks.navigate).toHaveBeenCalled();
		const lastCall = mocks.navigate.mock.calls.at(-1)?.[0] as {
			search: Record<string, unknown>;
		};
		expect(lastCall.search.q).toBe('ada');
		vi.useRealTimers();
	});

	// The access column sorts server-side on the full-access flag
	// (`sort_id=is_full_access`) — clicking its header must emit it, and the
	// query must actually be called with it.
	test('clicking the role column header navigates with sort_id=is_full_access', () => {
		renderRouteComponent(Route);

		fireEvent.click(screen.getByRole('columnheader', { name: 'Access' }));

		expect(mocks.navigate).toHaveBeenCalledTimes(1);
		const call = mocks.navigate.mock.calls[0]?.[0] as {
			search: Record<string, unknown>;
		};
		expect(call.search).toMatchObject({
			sort_id: 'is_full_access',
			sort_order: 'asc',
		});
	});

	test('requests sort_id=is_full_access from the members query when the URL already carries it', () => {
		mocks.search = { sortId: 'is_full_access', sortOrder: 'asc' };
		renderRouteComponent(Route);

		const lastCall =
			mocks.useStaffTenantRoleMembersQuery.mock.calls[
				mocks.useStaffTenantRoleMembersQuery.mock.calls.length - 1
			];
		expect(lastCall?.[0]).toMatchObject({
			sortId: 'is_full_access',
			sortOrder: 'asc',
		});
	});

	test('clicking next page advances pageIndex on the members query once more results exist', () => {
		mocks.useStaffTenantRoleMembersQuery.mockReturnValue(
			buildMembersQueryResult({ data: { users: MEMBER_ROWS, count: 50 } }),
		);

		renderRouteComponent(Route);

		fireEvent.click(
			screen.getByTestId('staff-tenant-role-members-table-next-page'),
		);

		const lastCall =
			mocks.useStaffTenantRoleMembersQuery.mock.calls[
				mocks.useStaffTenantRoleMembersQuery.mock.calls.length - 1
			];
		expect(lastCall?.[0]).toMatchObject({ pageIndex: 1 });
	});

	test('does not advance beyond the last page when no more results exist', () => {
		renderRouteComponent(Route);

		const nextPageButton = screen.getByTestId(
			'staff-tenant-role-members-table-next-page',
		);
		expect(nextPageButton.hasAttribute('disabled')).toBe(true);
	});

	// #999: a missing item count (the query still in flight for the destination
	// page) must be treated as UNKNOWN, not as zero. Treating it as zero makes
	// the page-clamp effect conclude "there are zero items" and immediately
	// revert page 2 back to page 1 — the [1, 2, 1] request sequence from the
	// issue. This mocks the query hook per-pageIndex, exactly like a real
	// fetch: page 0 resolves with a known count; page 1 is momentarily
	// in-flight with `data: undefined`.
	test('#999: does not clamp back to page 1 when the count is momentarily unavailable during a page transition', () => {
		mocks.useStaffTenantRoleMembersQuery.mockImplementation((variables) =>
			variables.pageIndex === 0
				? buildMembersQueryResult({
						data: { users: MEMBER_ROWS, count: 25 },
					})
				: buildMembersQueryResult({ data: undefined, isFetching: true }),
		);

		renderRouteComponent(Route);

		fireEvent.click(
			screen.getByTestId('staff-tenant-role-members-table-next-page'),
		);

		expect(
			screen.getByTestId('staff-tenant-role-members-table-page-label')
				.textContent,
		).toBe('Page 2');

		const requestedPageIndexes =
			mocks.useStaffTenantRoleMembersQuery.mock.calls.map(
				(call) => (call[0] as { pageIndex: number }).pageIndex,
			);
		// The bug reverts the LAST requested page back to 0 (displayed "Page 1")
		// once the effect observes the momentarily-missing count.
		expect(requestedPageIndexes.at(-1)).toBe(1);
	});

	// #999 review follow-up (warm-cache race): a deliberate reset (search,
	// sort, size, tenant, or role change) must always win over a clamp
	// derived from an ALREADY-WARM cached count for the destination query —
	// not just an absent one. The "reset pageIndex to 0" effect and the
	// clamp effect both read the pre-reset (stale) pageIndex in the same
	// commit; if the clamp computes against that stale value using a known
	// (warm) count, it can overwrite the reset with some clamped-but-nonzero
	// page instead of page 1. This is a different route into the same
	// symptom the cold-path test above fixed.
	test('#999: a filter change resets to page 1 even when the new query is already warm with a known, smaller count', () => {
		mocks.useStaffTenantRoleMembersQuery.mockImplementation((variables) =>
			buildMembersQueryResult({
				data: {
					users: MEMBER_ROWS,
					// q="ada" is already warm in the cache with a SMALLER known
					// count (25, size 20 -> last page index 1) than the page the
					// reader is currently on (5) — never undefined/in-flight.
					count: variables.q === 'ada' ? 25 : 1000,
				},
			}),
		);

		const { rerender } = renderRouteComponent(Route);
		const Component = routeComponent(Route);

		const nextButton = screen.getByTestId(
			'staff-tenant-role-members-table-next-page',
		);
		for (let index = 0; index < 5; index += 1) {
			fireEvent.click(nextButton);
		}
		expect(
			screen.getByTestId('staff-tenant-role-members-table-page-label')
				.textContent,
		).toBe('Page 6');

		// Simulate the URL already reflecting a committed search change (the
		// route reads search via Route.useSearch()) while the local pageIndex
		// state (5) is preserved across the re-render, exactly as it would be
		// for a real navigation.
		mocks.search = { q: 'ada' };
		rerender(<Component />);

		expect(
			screen.getByTestId('staff-tenant-role-members-table-page-label')
				.textContent,
		).toBe('Page 1');
	});
});

// step4b-review MAJOR 6: a large roster must scroll inside the table, never
// the app shell — mirrors the sibling contained-scroll test in
// staff/roles/$roleId/users.test.tsx.
describe('StaffTenantRoleMembersPage — contained scroll layout', () => {
	test('gives the shell a bounded h-full/min-h-0 flex chain down to the DataTable', () => {
		renderRouteComponent(Route);

		const shell = screen.getByTestId('staff-tenant-role-members-page');
		expect(shell.getAttribute('data-body-scroll')).toBe('contained');

		const table = screen.getByTestId('staff-tenant-role-members-table');

		const tabsContent = table.closest('.publy-detail-tab-body');
		expect(tabsContent).not.toBeNull();
		expect(tabsContent?.className).toContain('min-h-0');

		const tabsRoot = tabsContent?.closest('[data-slot="tabs"]');
		expect(tabsRoot).not.toBeNull();
		expect(tabsRoot?.className).toContain('min-h-0');
		expect(tabsRoot?.className).toContain('flex-1');
	});

	// #978: DataTable already renders its own `.publy-table-card` surface —
	// wrapping it in a `Card` produces two concentric rounded surfaces. This
	// route must render the table directly on the tab body, matching the
	// convention on staff/tenants.tsx and its siblings.
	test('#978: renders the table directly on the tab body, with no wrapping Card', () => {
		renderRouteComponent(Route);

		const table = screen.getByTestId('staff-tenant-role-members-table');
		expect(table.closest('[data-slot="card"]')).toBeNull();
	});
});

describe('makeRoleMemberColumns', () => {
	test('renders the first column as a link to the tenant user detail page using userId, not id', () => {
		const columns = makeRoleMemberColumns(
			TENANT_ID,
			(key) => TRANSLATIONS[key] ?? key,
			'en',
		);
		const nameColumn = columns.find((column) => column.id === 'name');
		const row = { original: MEMBER_ROWS[0] };
		const cellRenderer = nameColumn?.cell as (props: {
			row: typeof row;
		}) => JSX.Element;

		render(<>{cellRenderer({ row })}</>);

		const userLink = screen.getByRole('link', {
			name: /Ada Lovelace/,
		}) as HTMLAnchorElement;
		expect(userLink.getAttribute('href')).toBe(
			`/staff/tenants/${TENANT_ID}/users/user-1`,
		);
		expect(screen.getByText('Ada Lovelace').className).toContain(
			'publy-record-link',
		);
	});

	test('renders the access chip using the shared access formatter', () => {
		const columns = makeRoleMemberColumns(
			TENANT_ID,
			(key) => TRANSLATIONS[key] ?? key,
			'en',
		);
		const accessColumn = columns.find(
			(column) => column.id === 'is_full_access',
		);
		const cellRenderer = accessColumn?.cell as (props: {
			getValue: () => boolean;
		}) => JSX.Element;

		render(<>{cellRenderer({ getValue: () => true })}</>);

		expect(screen.getByText('Full access')).toBeTruthy();
	});

	test('renders the status pill using the shared status formatter and tone', () => {
		const columns = makeRoleMemberColumns(
			TENANT_ID,
			(key) => TRANSLATIONS[key] ?? key,
			'en',
		);
		const statusColumn = columns.find((column) => column.id === 'status');
		const cellRenderer = statusColumn?.cell as (props: {
			getValue: () => string | null;
		}) => JSX.Element;

		render(<>{cellRenderer({ getValue: () => 'Active' })}</>);

		expect(screen.getByText('Active')).toBeTruthy();
	});

	test('orders and labels the five design columns', () => {
		const columns = makeRoleMemberColumns(
			TENANT_ID,
			(key) => TRANSLATIONS[key] ?? key,
			'en',
		);

		expect(columns.map((column) => column.id)).toEqual([
			'name',
			'is_full_access',
			'otherRoles',
			'status',
			'joinedAt',
		]);
		expect(columns[2]?.header).toBe('Other roles');
		expect(columns[4]?.header).toBe('Member since');
	});

	test('renders other-role chips with overflow and the empty treatment', () => {
		const columns = makeRoleMemberColumns(
			TENANT_ID,
			(key) => TRANSLATIONS[key] ?? key,
			'en',
		);
		const otherRolesColumn = columns.find(
			(column) => column.id === 'otherRoles',
		);
		const cellRenderer = otherRolesColumn?.cell as (props: {
			row: { original: (typeof MEMBER_ROWS)[number] };
		}) => JSX.Element;

		const { rerender } = render(
			<>{cellRenderer({ row: { original: MEMBER_ROWS[0] } })}</>,
		);

		expect(screen.getByText('Editors').className).toContain('truncate');
		expect(screen.queryByText('Publishers')).toBeNull();
		expect(screen.getByText('+2').getAttribute('title')).toBe(
			'Publishers, Reviewers',
		);

		rerender(<>{cellRenderer({ row: { original: MEMBER_ROWS[1] } })}</>);
		expect(screen.getByText('No other roles')).toBeTruthy();
	});

	test('renders joined as month-year and uses a dash when joinedAt is null', () => {
		const columns = makeRoleMemberColumns(
			TENANT_ID,
			(key) => TRANSLATIONS[key] ?? key,
			'en',
		);
		const joinedColumn = columns.find((column) => column.id === 'joinedAt');
		const cellRenderer = joinedColumn?.cell as (props: {
			getValue: () => Date | null;
		}) => JSX.Element;

		const { rerender } = render(
			<>{cellRenderer({ getValue: () => MEMBER_ROWS[0].joinedAt })}</>,
		);
		expect(screen.getByText('Feb 2026')).toBeTruthy();

		rerender(<>{cellRenderer({ getValue: () => MEMBER_ROWS[1].joinedAt })}</>);
		expect(screen.getByText('—')).toBeTruthy();
	});
});

describe('StaffTenantRoleMembersPage on a phone', () => {
	beforeEach(() => stubWindowWidth(390));
	afterEach(() => vi.unstubAllGlobals());

	test('shows each member as a card with all its values and no table', () => {
		renderRouteComponent(Route);

		const cards = screen.getByTestId(
			'staff-tenant-role-members-table-phone-cards',
		);
		expect(screen.queryByRole('grid')).toBeNull();
		for (const text of [
			'Ada Lovelace',
			'ada@example.com',
			'Full access',
			'Grace Hopper',
			'No full access',
			'Suspended',
		]) {
			expect(within(cards).getByText(text)).toBeTruthy();
		}
	});

	test('a card opens the member by the global user id', () => {
		renderRouteComponent(Route);

		fireEvent.click(screen.getAllByRole('link', { name: 'list-open-row' })[0]!);
		expect(mocks.navigate).toHaveBeenCalledWith(
			expect.objectContaining({
				to: '/staff/tenants/$tenantId/users/$userId',
				params: { tenantId: TENANT_ID, userId: 'user-1' },
			}),
		);
	});

	test('the Sort button changes the sort of the route', () => {
		renderRouteComponent(Route);

		fireEvent.click(screen.getByRole('button', { name: 'list-sorted-by' }));
		fireEvent.click(
			screen.getByRole('button', { name: 'Status · list-sort-desc' }),
		);
		expect(mocks.navigate).toHaveBeenCalled();
	});
});
