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
import type { BulkAssignStaffRoleUsersInput } from '~/lib/query/staff-role-users';
import type { StaffUsersQueryVariables } from '~/lib/query/staff-users';

import type {
	BulkStaffRoleUserAssignActionResult,
	FindStaffUsersResponse,
	ResolveStaffRoleUserAssignmentsResult,
} from '@org/client-ts/models/index';

import type { AssignMembers } from './_use-assign-members';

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
		(variables: StaffUsersQueryVariables) => Promise<FindStaffUsersResponse>
	>(),
	holders:
		vi.fn<
			(variables: {
				userIds: string[];
			}) => Promise<ResolveStaffRoleUserAssignmentsResult>
		>(),
	mutateAsync:
		vi.fn<
			(
				variables: BulkAssignStaffRoleUsersInput,
			) => Promise<BulkStaffRoleUserAssignActionResult>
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
	useCanSeeStaffRoleHolders: () => mocks.canSeeHolders.value,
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

vi.mock('~/lib/query/staff-users', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-users')>();
	return {
		...actual,
		staffUsersApi: {
			list: {
				getFetchOptions: (variables: StaffUsersQueryVariables) => ({
					queryKey: ['test-list', variables],
					queryFn: () => mocks.list(variables),
				}),
			},
		},
	};
});

vi.mock('~/lib/query/staff-role-users', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-role-users')>();
	return {
		...actual,
		staffRoleUsersApi: {
			assignments: {
				getFetchOptions: (variables: { userIds: string[] }) => ({
					queryKey: ['test-holders', variables],
					queryFn: () => mocks.holders(variables),
				}),
			},
		},
		useBulkAssignStaffRoleUsersMutation: () => ({
			mutateAsync: mocks.mutateAsync,
		}),
	};
});

import { AssignMembersDrawer } from './_assign-members-drawer';

const ROLE_ID = 'role-1';
const user = (id: string, firstName: string) => ({
	id,
	email: `${firstName.toLowerCase()}@example.com`,
	firstName,
	lastName: 'Staff',
	roles: [],
});
const rowName = (firstName: string, present = false) =>
	`${present ? 'add-people-row-present' : 'add-people-row'}:${firstName} Staff,${firstName.toLowerCase()}@example.com,Editor`;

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
				roleId={ROLE_ID}
				roleName="Editor"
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
		within(dialog).getByRole('button', { name: `add-people-add:${count}` }),
	);
};

beforeEach(() => {
	mocks.list.mockResolvedValue({
		data: [user('u1', 'Alice'), user('u2', 'Bob'), user('u3', 'Carol')],
		totalCount: 230,
	});
	mocks.holders.mockResolvedValue({
		assignments: [{ userId: 'u3', isAssigned: true }],
	});
	mocks.mutateAsync.mockResolvedValue({ succeededCount: 2, failedCount: 0 });
});

afterEach(() => {
	cleanup();
	mocks.chosen.value = 0;
	vi.clearAllMocks();
});

describe('staff role add members panel', () => {
	test('asks the server nothing while closed', () => {
		renderDrawer(false);
		expect(mocks.list).not.toHaveBeenCalled();
		expect(mocks.holders).not.toHaveBeenCalled();
	});

	test('lists the first 100 on the server and greys who already holds the role', async () => {
		renderDrawer();

		expect(
			await screen.findByRole('button', { name: rowName('Alice') }),
		).toBeTruthy();
		expect(mocks.list.mock.calls[0]?.[0]).toMatchObject({ size: 100 });
		expect(mocks.holders).toHaveBeenCalledWith({
			roleId: ROLE_ID,
			userIds: ['u1', 'u2', 'u3'],
		});
		const holder = screen.getByRole('button', {
			name: rowName('Carol', true),
		});
		expect(
			holder.hasAttribute('disabled') || holder.ariaDisabled === 'true',
		).toBe(true);
		expect(screen.getByText('add-people-caption:3,230')).toBeTruthy();
	});

	test('without the holders grant it asks no holders: everyone can be chosen and the server says why', async () => {
		mocks.canSeeHolders.value = false;
		mocks.mutateAsync.mockResolvedValue({
			succeededCount: 0,
			failedCount: 1,
			failedItems: [{ userId: 'u3', reason: 'already_assigned' }],
		});
		try {
			renderDrawer();
			// Carol is not greyed: nobody told us she holds the role.
			fireEvent.click(
				await screen.findByRole('button', { name: rowName('Carol') }),
			);
			expect(mocks.holders).not.toHaveBeenCalled();

			await confirmWith(1);

			expect(
				await screen.findByText(
					'add-people-refused · refused-already-assigned:0',
				),
			).toBeTruthy();
		} finally {
			mocks.canSeeHolders.value = true;
		}
	});

	test('sorts by first name on the server', async () => {
		renderDrawer();
		await screen.findByRole('button', { name: rowName('Alice') });
		expect(mocks.list.mock.calls[0]?.[0]).toMatchObject({
			sortId: 'first_name',
			sortOrder: 'asc',
		});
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
		expect(
			mocks.list.mock.calls.some(([variables]) => variables.q === 'b'),
		).toBe(false);
	});

	test('saves nothing at the click, then adds the two chosen people after the confirmation', async () => {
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
				roleId: ROLE_ID,
				userIds: ['u2', 'u1'],
			}),
		);
		await waitFor(() =>
			expect(mocks.toastSuccess).toHaveBeenCalledWith(
				'staff-role-add-success:2,Editor',
			),
		);
		// Everyone was taken: the panel asks to close.
		await waitFor(() => expect(setOpen).toHaveBeenCalledWith(false));
	});

	test('keeps only the refused person chosen, with the reason, and no toast over it', async () => {
		mocks.chosen.value = 2;
		mocks.mutateAsync.mockResolvedValue({
			succeededCount: 1,
			failedCount: 1,
			failedItems: [{ userId: 'u2', reason: 'max_roles_exceeded' }],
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
			await screen.findByText('add-people-refused · refused-max-roles:0'),
		).toBeTruthy();
		expect(mocks.mutateAsync).toHaveBeenCalledTimes(1);
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});

	test('says the server reason when the save fails (403 on a full-access role)', async () => {
		const forbidden = {
			status: 403,
			title: 'Forbidden',
			translationKey: 'staff-role-full-access-forbidden',
		};
		mocks.mutateAsync.mockRejectedValue(forbidden);
		renderDrawer();
		fireEvent.click(
			await screen.findByRole('button', { name: rowName('Alice') }),
		);

		await confirmWith(1);

		await waitFor(() =>
			expect(mocks.failure).toHaveBeenCalledWith(forbidden, ''),
		);
		expect(onSessionExpired).not.toHaveBeenCalled();
	});

	test('says the lost connection when the request never reached the server', async () => {
		const offline = new TypeError('Failed to fetch');
		mocks.mutateAsync.mockRejectedValue(offline);
		renderDrawer();
		fireEvent.click(
			await screen.findByRole('button', { name: rowName('Alice') }),
		);

		await confirmWith(1);

		await waitFor(() =>
			expect(mocks.failure).toHaveBeenCalledWith(offline, ''),
		);
	});

	test('says in plain words that a deleted role no longer exists (404)', async () => {
		mocks.mutateAsync.mockRejectedValue({ responseStatusCode: 404 });
		renderDrawer();
		fireEvent.click(
			await screen.findByRole('button', { name: rowName('Alice') }),
		);

		await confirmWith(1);

		await waitFor(() =>
			expect(mocks.toastError).toHaveBeenCalledWith('add-people-role-gone'),
		);
		expect(mocks.failure).not.toHaveBeenCalled();
	});

	describe('101 people: the second batch fails', () => {
		const chooseAll101 = async () => {
			mocks.list.mockResolvedValue({
				data: Array.from({ length: 101 }, (_, i) => user(`p${i}`, `P${i}`)),
				totalCount: 101,
			});
			mocks.holders.mockResolvedValue({ assignments: [] });
			renderDrawer();
			fireEvent.click(
				await screen.findByRole('button', { name: 'add-people-choose-all' }),
			);
			await confirmWith(101);
		};

		test('a gateway error (502): the panel says what went in, no toast', async () => {
			mocks.mutateAsync
				.mockResolvedValueOnce({ succeededCount: 100, failedCount: 0 })
				.mockRejectedValueOnce({ responseStatusCode: 502 });

			await chooseAll101();

			expect(
				await screen.findByText('add-people-save-failed-some:100'),
			).toBeTruthy();
			expect(mocks.failure).not.toHaveBeenCalled();
			expect(mocks.toastError).not.toHaveBeenCalled();
			expect(mocks.toastSuccess).not.toHaveBeenCalled();
		});

		test('a 403 with its own cause: that cause is shown, never « nothing saved »', async () => {
			const forbidden = { status: 403, translationKey: 'some-cause' };
			mocks.mutateAsync
				.mockResolvedValueOnce({ succeededCount: 100, failedCount: 0 })
				.mockRejectedValueOnce(forbidden);

			await chooseAll101();

			await waitFor(() =>
				expect(mocks.failure).toHaveBeenCalledWith(forbidden, ''),
			);
			expect(
				await screen.findByText('add-people-save-failed-some:100'),
			).toBeTruthy();
			expect(screen.queryByText('add-people-save-failed-none')).toBeNull();
		});
	});

	test('the chip remove label is the name alone: the library adds the e-mail', async () => {
		renderDrawer();
		fireEvent.click(
			await screen.findByRole('button', { name: rowName('Alice') }),
		);

		expect(
			screen.getByRole('button', {
				name: /^add-people-remove:Alice Staff/,
			}),
		).toBeTruthy();
	});

	test("Back with choices: the panel's own question answers the router's request", async () => {
		const onLeavePage = vi.fn<() => void>();
		const onStayOnPage = vi.fn<() => void>();
		const view = renderDrawer();
		fireEvent.click(
			await screen.findByRole('button', { name: rowName('Alice') }),
		);
		fireEvent.click(screen.getByRole('button', { name: rowName('Bob') }));

		view.rerenderWith({
			isNavigationBlocked: true,
			onLeavePage,
			onStayOnPage,
		});

		expect(
			await screen.findByText('add-people-leave-title', undefined, {
				timeout: 3000,
			}),
		).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'add-people-stay' }));
		expect(onStayOnPage).toHaveBeenCalledTimes(1);
		expect(onLeavePage).not.toHaveBeenCalled();

		// The router's blocker resets on « Stay », then blocks the next Back.
		view.rerenderWith({});
		view.rerenderWith({
			isNavigationBlocked: true,
			onLeavePage,
			onStayOnPage,
		});
		fireEvent.click(
			await screen.findByRole('button', { name: 'add-people-leave' }),
		);
		expect(onLeavePage).toHaveBeenCalledTimes(1);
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
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
	});

	test('shows the failed state with its retry when the search fails', async () => {
		mocks.list.mockRejectedValueOnce(new Error('boom'));
		renderDrawer();

		fireEvent.click(await screen.findByRole('button', { name: 'retry' }));

		expect(
			await screen.findByRole('button', { name: rowName('Alice') }),
		).toBeTruthy();
	});
});
