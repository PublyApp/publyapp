/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AddPeopleFlow as AssignMembers } from '~/components/add-panel/use-add-people-flow';
import type { StaffTenantUsersQueryVariables } from '~/lib/query/staff-tenant-users';

import type {
	BulkTenantRoleUserAssignActionResult,
	FindTenantUsersAsStaffResult,
	ResolveTenantRoleUserAssignmentsAsStaffResult,
} from '@org/client-ts/models/index';

// jsdom has no `scrollTo` on elements; the panel brings its list back to the top on a new search.
if (!('scrollTo' in Element.prototype)) {
	Object.defineProperty(Element.prototype, 'scrollTo', {
		value: () => undefined,
		configurable: true,
	});
}

const mocks = vi.hoisted(() => ({
	canSeeHolders: { value: true },
	list: vi.fn<
		(
			variables: StaffTenantUsersQueryVariables,
		) => Promise<FindTenantUsersAsStaffResult>
	>(),
	holders:
		vi.fn<
			(variables: {
				userAccountIds: string[];
			}) => Promise<ResolveTenantRoleUserAssignmentsAsStaffResult>
		>(),
	mutateAsync:
		vi.fn<
			(variables: {
				tenantId: string;
				roleId: string;
				userAccountIds: string[];
			}) => Promise<BulkTenantRoleUserAssignActionResult>
		>(),
	toastSuccess: vi.fn<(message: string) => void>(),
	toastError: vi.fn<(message: string) => void>(),
	failure: vi.fn<(error: unknown, fallback: string) => Promise<void>>(),
	chosen: { value: 0 },
	isLoggedOut: vi.fn<(error: unknown) => boolean>(() => false),
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: Record<string, unknown>) =>
			options ? `${key}:${Object.values(options).join(',')}` : key,
	}),
}));

vi.mock('./_assign-permission', () => ({
	useCanSeeTenantRoleHolders: () => mocks.canSeeHolders.value,
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	toastLocalMutationResult: {
		success: mocks.toastSuccess,
		error: mocks.toastError,
	},
	displayLocalMutationFailure: mocks.failure,
}));

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.isLoggedOut,
}));

vi.mock('~/lib/query/staff-tenant-users', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-tenant-users')>();
	return {
		...actual,
		staffTenantUsersApi: {
			list: {
				getFetchOptions: (variables: StaffTenantUsersQueryVariables) => ({
					queryKey: ['test-list', variables],
					queryFn: () => mocks.list(variables),
				}),
			},
		},
	};
});

vi.mock('~/lib/query/staff-tenant-roles', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-tenant-roles')>();
	return {
		...actual,
		staffTenantRolesApi: {
			memberAssignmentResolution: {
				getFetchOptions: (variables: { userAccountIds: string[] }) => ({
					queryKey: ['test-holders', variables],
					queryFn: () => mocks.holders(variables),
				}),
			},
		},
		useBulkAssignStaffTenantRoleMembersMutation: () => ({
			mutateAsync: mocks.mutateAsync,
		}),
	};
});

import { AssignMembersDrawer } from './_assign-members-drawer';

const ROLE_ID = 'role-1';
const TENANT_ID = 'tenant-1';
// The person's own id and the membership id differ: the role is given by membership.
const user = (id: string, firstName: string) => ({
	id: `user-${id}`,
	userAccountId: id,
	email: `${firstName.toLowerCase()}@example.com`,
	firstName,
	lastName: 'Member',
	roles: [],
});
const rowName = (firstName: string, present = false) =>
	`${present ? 'add-people-row-present' : 'add-people-row'}:${firstName} Member,${firstName.toLowerCase()}@example.com,Editor`;

const setOpen = vi.fn<(isOpen: boolean) => void>();
const onSessionExpired = vi.fn<() => void>();

const noop = () => undefined;
const assign = (
	isOpen: boolean,
	dialogs: Partial<AssignMembers['dialogs']> = {},
): AssignMembers => ({
	canAssign: true,
	choices: mocks.chosen.value,
	isOpen,
	setOpen,
	setChoices: noop,
	dialogs: {
		isDiscardOpen: false,
		onDiscardOpenChange: noop,
		onDiscard: noop,
		isNavigationBlocked: false,
		onLeavePage: noop,
		onStayOnPage: noop,
		...dialogs,
	},
});

const renderDrawer = (
	isOpen = true,
	dialogs: Partial<AssignMembers['dialogs']> = {},
) => {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const tree = (blocked: Partial<AssignMembers['dialogs']>) => (
		<QueryClientProvider client={client}>
			<AssignMembersDrawer
				tenantId={TENANT_ID}
				roleId={ROLE_ID}
				roleName="Editor"
				memberCount={230}
				assign={assign(isOpen, blocked)}
				onSessionExpired={onSessionExpired}
			/>
		</QueryClientProvider>
	);
	const view = render(tree(dialogs));
	return {
		rerenderWith: (next: Partial<AssignMembers['dialogs']>) =>
			view.rerender(tree(next)),
	};
};

const confirmWith = async (count: number) => {
	fireEvent.click(
		await screen.findByRole('button', { name: `add-people-add:${count}` }),
	);
	const dialog = await screen.findByRole('alertdialog');
	fireEvent.click(
		within(dialog).getByRole('button', { name: `add-people-confirm:${count}` }),
	);
};

beforeEach(() => {
	mocks.list.mockResolvedValue({
		data: [user('u1', 'Alice'), user('u2', 'Bob'), user('u3', 'Carol')],
		nextCursor: 'next',
	});
	mocks.holders.mockResolvedValue({
		assignments: [{ userAccountId: 'u3', isAssigned: true }],
	});
	mocks.mutateAsync.mockResolvedValue({ succeededCount: 2, failedCount: 0 });
});

afterEach(() => {
	cleanup();
	mocks.chosen.value = 0;
	vi.clearAllMocks();
});

describe('organisation role add members panel', () => {
	test('asks the server nothing while closed', () => {
		renderDrawer(false);
		expect(mocks.list).not.toHaveBeenCalled();
		expect(mocks.holders).not.toHaveBeenCalled();
	});

	test('lists the first 100 by e-mail, greys who already holds the role, and counts from the organisation', async () => {
		renderDrawer();

		expect(
			await screen.findByRole('button', { name: rowName('Alice') }),
		).toBeTruthy();
		expect(mocks.list.mock.calls[0]?.[0]).toMatchObject({
			tenantId: TENANT_ID,
			size: 100,
			sortId: 'email',
			sortOrder: 'asc',
		});
		// Holders are asked by membership id, not by the person's own id.
		expect(mocks.holders).toHaveBeenCalledWith(
			expect.objectContaining({ userAccountIds: ['u1', 'u2', 'u3'] }),
		);
		const holder = screen.getByRole('button', {
			name: rowName('Carol', true),
		});
		expect(
			holder.hasAttribute('disabled') || holder.ariaDisabled === 'true',
		).toBe(true);
		expect(screen.getByText('add-people-caption:3,230')).toBeTruthy();
	});

	test('an organisation of one member: no caption, one row', async () => {
		mocks.list.mockResolvedValue({ data: [user('u1', 'Alice')] });
		renderDrawer();

		expect(
			await screen.findByRole('button', { name: rowName('Alice') }),
		).toBeTruthy();
		expect(screen.queryByText(/^add-people-caption/)).toBeNull();
	});

	test('without the holders grant it asks no holders and the server says why', async () => {
		mocks.canSeeHolders.value = false;
		mocks.mutateAsync.mockResolvedValue({
			succeededCount: 0,
			failedCount: 1,
			failedItems: [{ userAccountId: 'u3', reason: 'already_assigned' }],
		});
		try {
			renderDrawer();
			fireEvent.click(
				await screen.findByRole('button', { name: rowName('Carol') }),
			);
			expect(mocks.holders).not.toHaveBeenCalled();

			await confirmWith(1);

			expect(
				await screen.findByText('staff-role-add-refused-already-assigned'),
			).toBeTruthy();
		} finally {
			mocks.canSeeHolders.value = true;
		}
	});

	test('searches on the server once the typing has paused', async () => {
		renderDrawer();
		await screen.findByRole('button', { name: rowName('Alice') });

		fireEvent.change(screen.getByLabelText('add-people-search-label'), {
			target: { value: 'bo' },
		});

		await waitFor(() =>
			expect(mocks.list.mock.calls.at(-1)?.[0]).toMatchObject({ q: 'bo' }),
		);
	});

	test('saves nothing at the click, then adds the chosen memberships after the confirmation', async () => {
		mocks.chosen.value = 2;
		renderDrawer();
		fireEvent.click(
			await screen.findByRole('button', { name: rowName('Bob') }),
		);
		fireEvent.click(screen.getByRole('button', { name: rowName('Alice') }));
		expect(mocks.mutateAsync).not.toHaveBeenCalled();

		await confirmWith(2);

		await waitFor(() =>
			expect(mocks.mutateAsync).toHaveBeenCalledWith({
				tenantId: TENANT_ID,
				roleId: ROLE_ID,
				userAccountIds: ['u2', 'u1'],
			}),
		);
		await waitFor(() =>
			expect(mocks.toastSuccess).toHaveBeenCalledWith(
				'staff-role-add-success:2,Editor',
			),
		);
		await waitFor(() => expect(setOpen).toHaveBeenCalledWith(false));
	});

	test('keeps only the refused person chosen, with the organisation reason', async () => {
		mocks.chosen.value = 2;
		mocks.mutateAsync.mockResolvedValue({
			succeededCount: 1,
			failedCount: 1,
			failedItems: [{ userAccountId: 'u2', reason: 'not_found' }],
		});
		renderDrawer();
		fireEvent.click(
			await screen.findByRole('button', { name: rowName('Alice') }),
		);
		fireEvent.click(screen.getByRole('button', { name: rowName('Bob') }));

		await confirmWith(2);

		expect(
			await screen.findByText('add-people-partly-refused:1,1'),
		).toBeTruthy();
		expect(
			await screen.findByText('tenant-role-add-refused-not-found'),
		).toBeTruthy();
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});

	test('two people with the same name stay two rows with their own e-mail', async () => {
		mocks.list.mockResolvedValue({
			data: [
				{ ...user('u1', 'Alice'), email: 'alice.one@example.com' },
				{ ...user('u2', 'Alice'), email: 'alice.two@example.com' },
			],
		});
		renderDrawer();

		expect(
			await screen.findByRole('button', {
				name: 'add-people-row:Alice Member,alice.one@example.com,Editor',
			}),
		).toBeTruthy();
		expect(
			screen.getByRole('button', {
				name: 'add-people-row:Alice Member,alice.two@example.com,Editor',
			}),
		).toBeTruthy();
	});

	test('sends the person back to the sign-in when the session is lost', async () => {
		mocks.mutateAsync.mockRejectedValue(new Error('401'));
		mocks.isLoggedOut.mockReturnValue(true);
		renderDrawer();
		fireEvent.click(
			await screen.findByRole('button', { name: rowName('Alice') }),
		);

		await confirmWith(1);

		await waitFor(() => expect(onSessionExpired).toHaveBeenCalledTimes(1));
	});

	test('a search with more than a page says « more than 100 », never an invented number', async () => {
		renderDrawer();
		await screen.findByRole('button', { name: rowName('Alice') });

		fireEvent.change(screen.getByLabelText('add-people-search-label'), {
			target: { value: 'example' },
		});

		expect(await screen.findByText('add-people-found-more:100')).toBeTruthy();
		expect(screen.getByText('add-people-more-unknown')).toBeTruthy();
	});

	test('says after the e-mail when a member is suspended', async () => {
		mocks.list.mockResolvedValue({
			data: [{ ...user('u1', 'Alice'), status: 'Suspended' }],
		});
		renderDrawer();

		expect(
			await screen.findByRole('button', {
				name: 'add-people-row:Alice Member,alice@example.com · status-suspended,Editor',
			}),
		).toBeTruthy();
	});
});
