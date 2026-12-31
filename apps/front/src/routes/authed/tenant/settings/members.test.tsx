/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
	routeComponent,
	routeValidateSearch,
} from '~/__tests__/support/render-route';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

const pending = {
	isPending: true,
	isLoading: true,
	isFetching: true,
	isError: false,
	error: null,
	data: undefined as unknown,
	refetch: vi.fn<() => void>(),
};

const settled = (data: unknown) => ({
	...pending,
	isPending: false,
	isLoading: false,
	isFetching: false,
	data,
});

type MembersSearch = { tab?: 'invitations'; invite?: 1; roles?: string };

const mocks = vi.hoisted(() => ({
	members: undefined as unknown,
	invitations: undefined as unknown,
	invitationVariables: [] as { tenantId: string | null }[],
	memberVariables: [] as { cursor?: string; size?: number }[],
	granted: new Set<string>(),
	permissionsStatus: 'ready' as 'ready' | 'pending' | 'error',
	search: {} as MembersSearch,
	navigate: vi.fn<(options: Record<string, unknown>) => Promise<void>>(),
}));

vi.mock('@tanstack/react-router', () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useSearch: () => mocks.search,
		useNavigate: () => mocks.navigate,
	}),
	Link: ({
		to,
		search,
		activeOptions: _activeOptions,
		children,
		...props
	}: {
		to: string;
		search?: { tab?: string };
		activeOptions?: unknown;
		children?: ReactNode;
	}) => (
		<a href={search?.tab ? `${to}?tab=${search.tab}` : to} {...props}>
			{children}
		</a>
	),
	useBlocker: () => ({ status: 'idle' }),
	useRouter: () => ({
		invalidate: vi.fn<() => Promise<void>>(),
		navigate: vi.fn<(options: Record<string, unknown>) => Promise<void>>(),
	}),
}));

vi.mock('~/lib/query/tenants-for-picker', async () => {
	const actual = await vi.importActual<
		typeof import('~/lib/query/tenants-for-picker')
	>('~/lib/query/tenants-for-picker');
	return {
		...actual,
		useResolvedWorkspaceTenant: () => ({
			id: 'tenant-1',
			name: 'Acme',
			code: null,
			status: null,
		}),
	};
});

vi.mock('~/lib/permissions/use-permissions', () => ({
	usePermissions: () => ({
		status: mocks.permissionsStatus,
		hasFullAccess: false,
		can: (...keys: string[]) => keys.every((key) => mocks.granted.has(key)),
	}),
}));

// The role picker needs the roles queries: its own tests pin it.
vi.mock('./_member-roles-field', () => ({ MemberRolesField: () => null }));

// The drawer's own behaviour is pinned in _invite-member-drawer.test.tsx.
vi.mock('./_invite-member-drawer', () => ({
	InviteMemberDrawer: ({
		isOpen,
		onOpenChange,
	}: {
		isOpen: boolean;
		onOpenChange: (isOpen: boolean) => void;
	}) =>
		isOpen ? (
			<button
				type="button"
				data-testid="invite-drawer-stub"
				onClick={() => onOpenChange(false)}
			/>
		) : null,
}));

vi.mock('~/lib/query/auth', async () => {
	const actual =
		await vi.importActual<typeof import('~/lib/query/auth')>(
			'~/lib/query/auth',
		);
	return { ...actual, useCurrentUserQuery: () => ({ data: { id: 'me' } }) };
});

vi.mock('~/lib/query/tenant-members', async () => {
	const actual = await vi.importActual<
		typeof import('~/lib/query/tenant-members')
	>('~/lib/query/tenant-members');
	return {
		...actual,
		useTenantMembersQuery: (variables: { cursor?: string; size?: number }) => {
			mocks.memberVariables.push(variables);
			return mocks.members;
		},
		useTenantPendingInvitationsQuery: (variables: {
			tenantId: string | null;
		}) => {
			mocks.invitationVariables.push(variables);
			return variables.tenantId === null ? pending : mocks.invitations;
		},
		useTenantMemberActionMutations: () => ({
			suspend: { isPending: false, mutate: vi.fn<() => void>() },
			reactivate: { isPending: false, mutate: vi.fn<() => void>() },
			remove: { isPending: false, mutate: vi.fn<() => void>() },
		}),
	};
});

const EN_LABELS: TestLabelMap = {
	members: 'Members',
	'common:member': 'Member',
	'active-members': 'Members',
	'common:pending-invitations': 'Pending invitations',
	'common:full-access': 'Full access',
	'common:standard-access': 'Standard access',
	'common:status-active': 'Active',
	'common:members': 'Members',
	'common:list-roles': 'Roles',
	'common:access': 'Access',
	'common:status': 'Status',
	'common:invitation': 'Invitation',
	'common:pending': 'Pending',
	'team-members-empty-title': 'No team members yet',
	'pending-invitations-empty-title': 'No pending invitations',
	'read-only': 'Read only',
	'common:invite-member': 'Invite member',
	'invite-member': 'Invite member',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => EN_LABELS[key] ?? key,
		i18n: { resolvedLanguage: 'en', language: 'en' },
	}),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { Route } from './members';

const TenantSettingsMembersPage = routeComponent(Route);

const memberItem = {
	id: 'user-1',
	userAccountId: 'account-1',
	email: 'ada@example.com',
	firstName: 'Ada',
	lastName: 'Lovelace',
	status: 'Active',
	isFullAccess: true,
	roles: ['Editor', 'Reviewer'],
	roleItems: [
		{ id: 'role-1', name: 'Editor', isDefault: false, isFullAccess: false },
		{ id: 'role-2', name: 'Reviewer', isDefault: false, isFullAccess: false },
	],
};

const invitationItem = {
	id: 'invitation-1',
	email: 'grace@example.com',
	scope: 'tenant',
	roles: [],
	// The API serializes the enum: the real wire casing is the PascalCase name.
	status: 'Pending',
	expiresAt: null,
	createdAt: new Date('2026-12-01T00:00:00Z'),
	invitedByName: 'Staff Admin',
};

afterEach(() => {
	mocks.permissionsStatus = 'ready';
	mocks.granted.clear();
	mocks.search = {};
	mocks.invitationVariables = [];
	cleanup();
	vi.clearAllMocks();
});

const openInvitationsTab = () => {
	mocks.granted.add('tenant.invitations.view');
	mocks.search = { tab: 'invitations' };
};

const tabTexts = () => screen.getAllByRole('tab').map((tab) => tab.textContent);

describe('TenantSettingsMembersPage', () => {
	describe('the tabs', () => {
		beforeEach(() => {
			mocks.members = settled({ data: [memberItem], nextCursor: null });
			mocks.invitations = settled({
				data: [invitationItem, { ...invitationItem, id: 'invitation-2' }],
				nextCursor: null,
			});
		});

		test('each tab shows its count, and the default one shows the roster only', () => {
			mocks.granted.add('tenant.invitations.view');
			render(<TenantSettingsMembersPage />);

			expect(tabTexts()).toEqual(['Members1', 'Pending invitations2']);
			const active = screen.getByRole('tab', { selected: true });
			expect(active.textContent).toContain('Members');
			expect(active.getAttribute('href')).toBe('/tenant/settings/members');
			expect(
				within(screen.getByRole('tabpanel')).getByText('Ada Lovelace'),
			).toBeTruthy();
			expect(screen.queryByText('grace@example.com')).toBeNull();
		});

		test('?tab=invitations shows the invitations only', () => {
			openInvitationsTab();
			render(<TenantSettingsMembersPage />);

			const active = screen.getByRole('tab', { selected: true });
			expect(active.getAttribute('href')).toBe(
				'/tenant/settings/members?tab=invitations',
			);
			expect(screen.getAllByText('grace@example.com')).toHaveLength(2);
			expect(screen.queryByText('Ada Lovelace')).toBeNull();
		});

		test('a full first page counts as « at least », a list still loading has no count', () => {
			mocks.granted.add('tenant.invitations.view');
			mocks.members = settled({ data: [memberItem], nextCursor: 'cursor-2' });
			mocks.invitations = pending;
			render(<TenantSettingsMembersPage />);

			expect(tabTexts()).toEqual(['Members1+', 'Pending invitations']);
		});

		test('without the right to view invitations there is no second tab, and no request for it', () => {
			mocks.search = { tab: 'invitations' };
			render(<TenantSettingsMembersPage />);

			expect(tabTexts()).toEqual(['Members1']);
			expect(screen.getByText('Ada Lovelace')).toBeTruthy();
			expect(
				mocks.invitationVariables.every(({ tenantId }) => tenantId === null),
			).toBe(true);
		});

		test.each([
			['load', 'pending'],
			['cannot be read', 'error'],
		] as const)(
			'the invitations tab of the URL stays while the permissions %s',
			(_label, status) => {
				mocks.search = { tab: 'invitations' };
				mocks.permissionsStatus = status;
				render(<TenantSettingsMembersPage />);

				expect(
					screen.getByRole('tab', { selected: true }).textContent,
				).toContain('Pending invitations');
			},
		);

		test('opening the invite drawer keeps the tab', () => {
			openInvitationsTab();
			mocks.granted.add('tenant.invitations.create');
			render(<TenantSettingsMembersPage />);
			fireEvent.click(screen.getByTestId('tenant-invite-member'));

			expect(mocks.navigate).toHaveBeenCalledWith({
				search: { tab: 'invitations', invite: 1 },
				resetScroll: false,
			});
		});

		test('only ?tab=invitations is kept in the URL', () => {
			const validateSearch = routeValidateSearch(Route);

			expect(validateSearch({ tab: 'invitations' })).toEqual({
				tab: 'invitations',
			});
			expect(validateSearch({ tab: 'members' })).toEqual({});
		});
	});

	test('renders the real roster rows', () => {
		mocks.members = settled({ data: [memberItem], nextCursor: null });
		mocks.invitations = settled({ data: [invitationItem], nextCursor: null });
		render(<TenantSettingsMembersPage />);

		expect(screen.getByRole('heading', { name: 'Members' })).toBeTruthy();
		expect(screen.getByTestId('account-read-only-badge')).toBeTruthy();
		expect(screen.getByText('Ada Lovelace')).toBeTruthy();
		expect(screen.getByText('ada@example.com')).toBeTruthy();
		expect(screen.getByText('Full access')).toBeTruthy();
		// The roles the API returns are shown, not just the access flag.
		// (one chip per role in the column, and the line under the name that a phone shows).
		expect(screen.getByText('Editor, Reviewer')).toBeTruthy();
		expect(screen.getByText('Editor')).toBeTruthy();
		expect(screen.getByText('Reviewer')).toBeTruthy();
		expect(screen.getByTestId('member-roles-inline')).toBeTruthy();
	});

	test('renders the real pending invitation rows', () => {
		openInvitationsTab();
		mocks.members = settled({ data: [memberItem], nextCursor: null });
		mocks.invitations = settled({ data: [invitationItem], nextCursor: null });
		render(<TenantSettingsMembersPage />);

		expect(screen.getByTestId('account-read-only-badge')).toBeTruthy();
		expect(screen.getByText('grace@example.com')).toBeTruthy();
		// Under the e-mail: when it was sent, and by whom.
		expect(screen.getByText(/invitation-sent-by/)).toBeTruthy();
		// The PascalCase wire status is normalized before translation (shown in
		// its column, and under the name on a phone).
		expect(screen.getAllByText('Pending')).toHaveLength(2);
	});

	test('renders both lists as data tables with their columns', () => {
		mocks.members = settled({ data: [memberItem], nextCursor: null });
		mocks.invitations = settled({ data: [invitationItem], nextCursor: null });
		const headers = () =>
			within(screen.getByRole('grid'))
				.getAllByRole('columnheader')
				.map((header) => header.textContent);
		const view = render(<TenantSettingsMembersPage />);
		expect(headers()).toEqual(['Member', 'Roles', 'Access', 'Status']);

		openInvitationsTab();
		view.rerender(<TenantSettingsMembersPage />);
		expect(headers()).toEqual(['Invitation', 'Roles', 'Status']);
	});

	test('shows the shared table skeleton while each list loads', () => {
		mocks.members = pending;
		mocks.invitations = pending;
		const view = render(<TenantSettingsMembersPage />);

		expect(
			screen.getByTestId('tenant-settings-team-members-table-loading'),
		).toBeTruthy();

		openInvitationsTab();
		view.rerender(<TenantSettingsMembersPage />);
		expect(
			screen.getByTestId('tenant-settings-pending-invitations-table-loading'),
		).toBeTruthy();
		expect(screen.queryAllByRole('grid').length).toBe(0);
	});

	test('asks for the next cursor page and keeps the page size', () => {
		mocks.members = settled({ data: [memberItem], nextCursor: 'cursor-2' });
		mocks.invitations = settled({ data: [], nextCursor: null });
		render(<TenantSettingsMembersPage />);

		fireEvent.click(
			screen.getByTestId('tenant-settings-team-members-table-next-page'),
		);

		expect(mocks.memberVariables.at(-1)).toMatchObject({
			tenantId: 'tenant-1',
			cursor: 'cursor-2',
			size: 50,
			sortId: 'created_at',
			sortOrder: 'desc',
		});
	});

	test('shows an honest empty state per tab when a list is empty', () => {
		mocks.members = settled({ data: [], nextCursor: null });
		mocks.invitations = settled({ data: [], nextCursor: null });
		const view = render(<TenantSettingsMembersPage />);

		expect(
			screen.getByTestId('tenant-settings-team-members-table-empty'),
		).toBeTruthy();

		openInvitationsTab();
		view.rerender(<TenantSettingsMembersPage />);
		expect(
			screen.getByTestId('tenant-settings-pending-invitations-table-empty'),
		).toBeTruthy();
	});

	test('keeps the invitations tab usable when the members list fails', () => {
		mocks.members = {
			...settled(undefined),
			isError: true,
			error: new Error('boom'),
		};
		mocks.invitations = settled({ data: [invitationItem], nextCursor: null });
		const view = render(<TenantSettingsMembersPage />);

		expect(
			screen.getByTestId('tenant-settings-team-members-table-error'),
		).toBeTruthy();

		openInvitationsTab();
		view.rerender(<TenantSettingsMembersPage />);
		expect(screen.getByText('grace@example.com')).toBeTruthy();
	});

	test('offers no pretend-to-work invite controls', () => {
		mocks.members = settled({ data: [memberItem], nextCursor: null });
		mocks.invitations = settled({ data: [], nextCursor: null });
		render(<TenantSettingsMembersPage />);

		expect(screen.queryAllByRole('textbox').length).toBe(0);
		expect(screen.queryByRole('button', { name: /invite/i })).toBeNull();
	});

	test('the roster is read-only without a member permission', () => {
		mocks.members = settled({ data: [memberItem], nextCursor: null });
		mocks.invitations = settled({ data: [], nextCursor: null });
		render(<TenantSettingsMembersPage />);

		expect(screen.getByTestId('account-read-only-badge')).toBeTruthy();
		expect(screen.queryByTestId('tenant-member-actions-user-1')).toBeNull();
	});

	test('a user who can act gets row menus and no read-only badge on the roster', () => {
		mocks.granted.add('tenant.members.suspend');
		mocks.granted.add('tenant.members.remove');
		mocks.members = settled({
			data: [
				{ ...memberItem, isFullAccess: false },
				{
					...memberItem,
					id: 'me',
					email: 'me@example.com',
					isFullAccess: false,
				},
			],
			nextCursor: null,
		});
		mocks.invitations = settled({ data: [], nextCursor: null });
		render(<TenantSettingsMembersPage />);

		expect(screen.queryByTestId('account-read-only-badge')).toBeNull();
		expect(screen.getByTestId('tenant-member-actions-user-1')).toBeTruthy();
		// The own row shows the disabled trigger, not a menu.
		expect(screen.queryByTestId('tenant-member-actions-me')).toBeNull();
	});

	test('the invite button needs invitations.create and opens the drawer through the URL', () => {
		mocks.members = settled({ data: [memberItem], nextCursor: null });
		mocks.invitations = settled({ data: [], nextCursor: null });
		const { unmount } = render(<TenantSettingsMembersPage />);

		expect(screen.queryByTestId('tenant-invite-member')).toBeNull();
		unmount();

		mocks.granted.add('tenant.invitations.create');
		render(<TenantSettingsMembersPage />);
		fireEvent.click(screen.getByTestId('tenant-invite-member'));

		expect(mocks.navigate).toHaveBeenCalledWith({
			search: { invite: 1 },
			resetScroll: false,
		});
	});

	test('the drawer is open when the URL says so, and closing clears it', () => {
		mocks.granted.add('tenant.invitations.create');
		mocks.search = { invite: 1 };
		mocks.members = settled({ data: [memberItem], nextCursor: null });
		mocks.invitations = settled({ data: [], nextCursor: null });
		render(<TenantSettingsMembersPage />);

		fireEvent.click(screen.getByTestId('invite-drawer-stub'));

		expect(mocks.navigate).toHaveBeenCalledWith({
			search: { invite: undefined },
			resetScroll: false,
		});
	});

	test('only ?invite=1 is a valid invite search', () => {
		const validateSearch = routeValidateSearch(Route);

		expect(validateSearch({ invite: 1 })).toEqual({ invite: 1 });
		expect(validateSearch({ invite: 2 })).toEqual({});
		expect(validateSearch({})).toEqual({});
	});

	test('?roles=<userId> is the change-roles drawer, any other value is dropped', () => {
		const validateSearch = routeValidateSearch(Route);

		expect(validateSearch({ roles: 'user-1' })).toEqual({ roles: 'user-1' });
		expect(validateSearch({ roles: '' })).toEqual({});
		expect(validateSearch({ roles: 7 })).toEqual({});
	});

	describe('the change-roles link', () => {
		const grantRoleChange = () => {
			for (const key of [
				'members.manage',
				'roles.assign_members',
				'roles.view',
			]) {
				mocks.granted.add(`tenant.${key}`);
			}
		};
		const roster = () => {
			mocks.members = settled({
				data: [{ ...memberItem, isFullAccess: false }],
				nextCursor: null,
			});
			mocks.invitations = settled({ data: [], nextCursor: null });
		};

		test('is not refused while the permissions are still loading', async () => {
			mocks.search = { roles: 'user-1' };
			mocks.permissionsStatus = 'pending';
			roster();
			const client = new QueryClient();
			const page = () => (
				<QueryClientProvider client={client}>
					<TenantSettingsMembersPage />
				</QueryClientProvider>
			);
			const view = render(page());

			expect(mocks.navigate).not.toHaveBeenCalled();

			grantRoleChange();
			mocks.permissionsStatus = 'ready';
			view.rerender(page());

			expect(mocks.navigate).not.toHaveBeenCalled();
			expect(
				await screen.findByTestId('change-member-roles-drawer'),
			).toBeTruthy();
		});

		test('that cannot be served cleans the URL by replacing the entry, so Back is not trapped', () => {
			mocks.search = { roles: 'someone-else' };
			grantRoleChange();
			roster();
			render(<TenantSettingsMembersPage />);

			expect(mocks.navigate).toHaveBeenCalledTimes(1);
			expect(mocks.navigate).toHaveBeenCalledWith({
				search: { roles: undefined },
				replace: true,
				resetScroll: false,
			});
		});
	});

	test('steps back to the previous page when the current one becomes empty', () => {
		mocks.members = settled({ data: [memberItem], nextCursor: 'cursor-2' });
		mocks.invitations = settled({ data: [], nextCursor: null });
		const view = render(<TenantSettingsMembersPage />);
		fireEvent.click(
			screen.getByTestId('tenant-settings-team-members-table-next-page'),
		);
		expect(mocks.memberVariables.at(-1)).toMatchObject({ cursor: 'cursor-2' });

		// The last member of page 2 was removed: the refetch comes back empty.
		mocks.members = settled({ data: [], nextCursor: null });
		view.rerender(<TenantSettingsMembersPage />);

		expect(mocks.memberVariables.at(-1)?.cursor).toBeUndefined();
	});

	test('a non-owner never gets a menu on an owner row', () => {
		mocks.granted.add('tenant.members.remove');
		mocks.members = settled({
			// The API's answer: the owner row is closed to this viewer.
			data: [
				{ ...memberItem, canBeChanged: false },
				{ ...memberItem, id: 'user-2', isFullAccess: false },
			],
			nextCursor: null,
		});
		mocks.invitations = settled({ data: [], nextCursor: null });
		render(<TenantSettingsMembersPage />);

		// memberItem (user-1) is an owner and the stubbed actor is not.
		expect(screen.queryByTestId('tenant-member-actions-user-1')).toBeNull();
		expect(screen.getByTestId('tenant-member-actions-user-2')).toBeTruthy();
	});
});
