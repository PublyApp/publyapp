import type { UseNavigateResult } from '@tanstack/react-router';
/** @vitest-environment jsdom */
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TestLocaleLabelMap } from '~/lib/testing/test-label-map';

type StaffRolesQueryModule = typeof import('~/lib/query/staff-roles');
type StaffRoleUsersQueryModule = typeof import('~/lib/query/staff-role-users');
type StaffListTeamModule = typeof import('../../_staff-list-team');

/** The members of a query result this route reads; `data` stays `unknown`
 * because the suite feeds deliberately malformed payloads. */
type QueryStub = {
	data: unknown;
	error: unknown;
	isPending: boolean;
	isError: boolean;
	isFetching?: boolean;
	refetch: () => void;
};

const mocks = vi.hoisted(() => ({
	locale: 'en',
	staffUserStatusTone: vi.fn<
		(typeof import('~/lib/staff-user-status'))['staffUserStatusTone']
	>((value) => (value?.toLowerCase() === 'active' ? 'success' : 'warning')),
	navigate: vi.fn<UseNavigateResult<string>>(),
	useStaffRoleDetailsQuery:
		vi.fn<
			(
				...args: Parameters<StaffRolesQueryModule['useStaffRoleDetailsQuery']>
			) => QueryStub
		>(),
	useStaffRoleUsersQuery:
		vi.fn<
			(
				...args: Parameters<StaffRoleUsersQueryModule['useStaffRoleUsersQuery']>
			) => QueryStub
		>(),
	shouldLogoutForFailure: vi.fn<(error: unknown) => boolean>(() => false),
	useStaffTeamOverview: vi.fn<StaffListTeamModule['useStaffTeamOverview']>(),
	listPageProps: null as Record<string, unknown> | null,
}));

const labelMap: TestLocaleLabelMap = {
	en: {
		'common:status-active': 'Active',
		'common:status-suspended': 'Suspended',
		'common:status-unknown': 'Unknown',
	},
	fr: {
		'common:status-active': 'Actif',
		'common:status-suspended': 'Suspendu',
		'common:status-unknown': 'Inconnu',
	},
};

vi.mock('@tanstack/react-router', () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useParams: () => ({ roleId: 'role-1' }),
		useSearch: () => ({}),
		useNavigate: () => mocks.navigate,
	}),
	useBlocker: () => ({ status: 'idle' }),
	useRouter: () => ({
		...routerEvents,
		history: {
			back: vi.fn<() => void>(),
			location: { state: { __TSR_index: 0 } },
		},
	}),
	Link: ({
		children,
		href,
		to,
		params,
		...props
	}: {
		children: ReactNode;
		href?: string;
		to?: string;
		params?: Record<string, string>;
	}) => {
		let targetHref = href ?? to ?? '';
		if (params && targetHref) {
			for (const [key, value] of Object.entries(params)) {
				targetHref = targetHref.replace(`$${key}`, value);
			}
		}
		return createElement('a', { href: targetHref, ...props }, children);
	},
}));

vi.mock('~/components/ui/product-page', () => ({
	StatusPill: ({ children }: { children: ReactNode }) =>
		createElement('span', { 'data-testid': 'status-pill' }, children),
}));

vi.mock('~/lib/staff-user-status', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/staff-user-status')>();
	return {
		...actual,
		staffUserStatusTone: mocks.staffUserStatusTone,
	};
});

vi.mock('~/components/ui/person-avatar', () => ({
	PersonAvatar: ({ name }: { name: string }) =>
		createElement('span', { 'data-testid': 'initials' }, name),
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => labelMap[mocks.locale]?.[key] ?? key,
	}),
}));

vi.mock('~/lib/query/staff-role-users', () => ({
	// The route's query spec reads the declaration; this suite never runs the
	// loader, so the stub is never called.
	staffRoleUsersApi: {
		users: {
			getKey: () => ['staffRoleUsersApi.users'],
			getFetchOptions: () => ({
				queryKey: ['staffRoleUsersApi.users'],
				queryFn: () => Promise.resolve({}),
			}),
		},
	},
	toStaffRoleUserRows: (rows: unknown[] | null | undefined) => rows ?? [],
	useStaffRoleUsersQuery: mocks.useStaffRoleUsersQuery,
}));

vi.mock('~/lib/query/staff-roles', async (importOriginal) => ({
	// The team side panel (`_staff-list-team`) reads the real query keys/options.
	...(await importOriginal<typeof import('~/lib/query/staff-roles')>()),
	toStaffRoleDetails: (
		data: { id: string; name: string; userAccountCount: number } | undefined,
	) => (data?.id && data.name ? data : null),
	useStaffRoleDetailsQuery: mocks.useStaffRoleDetailsQuery,
	selectStaffRoleCrumbName: () => undefined,
	staffRoleCrumbQuery: () => undefined,
}));

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.shouldLogoutForFailure,
}));

vi.mock('~/components/error-views/AppErrorView', () => ({
	AppErrorView: ({ testId }: { testId?: string }) =>
		createElement('div', { 'data-testid': testId ?? 'app-error-view' }),
}));

vi.mock('../../_staff-list-team', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('../../_staff-list-team')>();
	return {
		...actual,
		useStaffTeamOverview: mocks.useStaffTeamOverview,
	};
});

vi.mock('~/components/list/list-page', () => ({
	ListPage: (props: Record<string, unknown>) => {
		mocks.listPageProps = props;
		return createElement(
			'div',
			{
				'data-testid': props.testId as string,
				'data-count': String(props.count),
			},
			props.errorContent as ReactNode,
		);
	},
}));

const assignPermission = vi.hoisted(() => ({ canAssign: true }));

// The wiring has its own suite (`_use-assign-members.test.tsx`): here the
// page only has to show the header button, and the panel is a stub.
vi.mock('./_use-assign-members', () => ({
	useAssignMembers: () => ({
		canAssign: assignPermission.canAssign,
		setOpen: vi.fn<(isOpen: boolean) => void>(),
	}),
}));
vi.mock('./_assign-members-drawer', () => ({
	AssignMembersDrawer: () => null,
}));

vi.mock('../../_staff-list-team', () => ({
	useStaffTeamOverview: mocks.useStaffTeamOverview,
	buildStaffTeamPanelGroups: () => [],
}));

import { renderRouteComponent } from '~/__tests__/support/render-route';
import { routerEvents } from '~/__tests__/support/router-events';

import { buildColumns } from './_users-columns';
import { Route } from './users';

vi.mock('~/lib/permissions/use-holds-all-staff-permissions', () => ({
	useHoldsAllStaffPermissions: () => true,
	useIsFullAccessStaff: () => true,
}));
const listPageProps = <K extends string>(key: K) =>
	(mocks.listPageProps as Record<string, unknown> | null)?.[key];

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

beforeEach(() => {
	mocks.shouldLogoutForFailure.mockReturnValue(false);
	mocks.useStaffRoleDetailsQuery.mockReturnValue({
		data: {
			id: 'role-1',
			name: 'Billing',
			userAccountCount: 3,
		},
		isPending: false,
		isError: false,
		error: null,
		refetch: vi.fn<() => void>(),
	});
	mocks.useStaffRoleUsersQuery.mockReturnValue({
		data: { users: [], count: 3 },
		isPending: false,
		isError: false,
		isFetching: false,
		error: null,
		refetch: vi.fn<() => void>(),
	});
	mocks.useStaffTeamOverview.mockReturnValue({
		counts: { staff: 10, invitations: 10, roles: 7 },
		staffCounts: null,
		invitationCounts: null,
		roles: [],
	});
});

describe('staff role users columns', () => {
	test('has the three designed columns in order', () => {
		const columns = buildColumns((key: string) => key);
		expect(columns.map((column) => column.id)).toEqual([
			'name',
			'email',
			'status',
		]);
		expect(columns.map((column) => column.width)).toEqual([250, 270, 170]);
	});

	test('renders the first column as a link to staff user detail', () => {
		const columns = buildColumns((key: string) =>
			key === 'status-active' ? 'Active' : key,
		);
		const nameCell = columns.find((column) => column.id === 'name');
		const row = {
			id: '333',
			firstName: 'Ada',
			lastName: 'Lovelace',
			email: 'ada@example.com',
			avatarUrl: null,
			status: 'Active' as const,
			canBeChanged: true,
		};

		render(<>{nameCell?.cell(row)}</>);

		const userLink = screen.getByRole('link', {
			name: /Ada Lovelace/,
		}) as HTMLAnchorElement;
		expect(userLink.getAttribute('href')).toBe('/staff/staff-users/333');
		expect(userLink.querySelector('.publy-record-link')).not.toBeNull();
	});

	test.each([
		['en', 'Active', 'Active'],
		['en', 'Suspended', 'Suspended'],
		['en', null, 'Unknown'],
		['fr', 'Active', 'Actif'],
		['fr', 'Suspended', 'Suspendu'],
		['fr', null, 'Inconnu'],
	])(
		'renders %s status %s as %s in a status pill and applies tone',
		(locale, status, expectedLabel) => {
			mocks.locale = locale;
			const columns = buildColumns(
				(key: string) => labelMap[locale]?.[key] ?? key,
			);
			const statusCell = columns.find((column) => column.id === 'status');
			render(
				<>
					{statusCell?.cell({
						id: '333',
						firstName: 'Ada',
						lastName: 'Lovelace',
						email: 'ada@example.com',
						avatarUrl: null,
						canBeChanged: true,
						status: status as 'Active' | 'Suspended' | null,
					})}
				</>,
			);

			expect(screen.getByTestId('status-pill').textContent).toBe(expectedLabel);
			expect(mocks.staffUserStatusTone).toHaveBeenCalledWith(status);
		},
	);
});

describe('staff role users page', () => {
	test('renders the users inset with the API count and the add-members button', () => {
		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-role-users-page')).toBeTruthy();
		expect(screen.getByTestId('staff-role-users-table')).toBeTruthy();
		expect(listPageProps('count')).toBe(3);
		expect(listPageProps('title')).toBe('users');
		expect(listPageProps('defaultColumns')).toEqual([
			'name',
			'email',
			'status',
		]);
		// In the header of the page, not in the list.
		expect(
			screen.getByRole('button', { name: 'add-people-title' }),
		).toBeTruthy();
		expect(listPageProps('newAction')).toBeUndefined();
	});

	test('hides the add-members button unless the caller holds the permissions', () => {
		assignPermission.canAssign = false;
		try {
			renderRouteComponent(Route);
			expect(
				screen.queryByRole('button', { name: 'add-people-title' }),
			).toBeNull();
		} finally {
			assignPermission.canAssign = true;
		}
	});

	test('the detail-tab chain only grows, no box has a fixed height', () => {
		renderRouteComponent(Route);

		const tabsContent = screen
			.getByTestId('staff-role-users-table')
			.closest('[data-slot="tabs-content"], [role="tabpanel"]');
		expect(tabsContent).not.toBeNull();
		expect(tabsContent?.className).toContain('flex-1');
		expect(tabsContent?.className).not.toContain('min-h-0');
		const tabsRoot = tabsContent?.closest('[data-slot="tabs"]');
		expect(tabsRoot?.className).toContain('flex-1');
		expect(tabsRoot?.className).not.toContain('min-h-0');
		const page = screen.getByTestId('staff-role-users-page');
		expect(page.className).toContain('min-h-full');
		expect(page.className).not.toMatch(/(^| )(h-full|min-h-0)( |$)/);
	});

	test('renders the not-found view for a malformed detail payload', () => {
		// A 200 with a payload missing the role identity: `toStaffRoleDetails`
		// returns null, the payload is not "empty" for QueryDisplay, so the
		// children branch must render the 404 view instead of a blank page.
		mocks.useStaffRoleDetailsQuery.mockReturnValue({
			data: { userAccountCount: 3 },
			isPending: false,
			isError: false,
			error: null,
			refetch: vi.fn<() => void>(),
		});

		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-role-users-empty')).toBeTruthy();
		expect(screen.queryByTestId('staff-role-users-page')).toBeNull();
	});

	test('passes the 403 explanation to the list error state', () => {
		mocks.useStaffRoleUsersQuery.mockReturnValue({
			data: undefined,
			isPending: false,
			isError: true,
			isFetching: false,
			error: { status: 403, responseStatusCode: 403 },
			refetch: vi.fn<() => void>(),
		});

		renderRouteComponent(Route);

		expect(
			screen.getByText('no-permission-to-view-assigned-users'),
		).toBeTruthy();
		expect(listPageProps('errorContent')).toBeTruthy();
	});
});
