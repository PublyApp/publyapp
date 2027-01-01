import type { QueryClient } from '@tanstack/react-query';
import type { UseNavigateResult } from '@tanstack/react-router';
/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	fireEvent,
	screen,
	waitFor,
	within,
} from '@testing-library/react';
import * as React from 'react';
import { createElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

const USER_A = '11111111-1111-1111-1111-111111111111';
const USER_B = '22222222-2222-2222-2222-222222222222';

type StaffUsersQueryModule = typeof import('~/lib/query/staff-users');
type StaffRolesQueryModule = typeof import('~/lib/query/staff-roles');
type MutationToastModule =
	typeof import('~/lib/mutation-feedback/mutation-toast');
type StubQueryResult = ReturnType<typeof buildSettledQueryResult>;
type UpdateStaffUserFn = ReturnType<
	StaffUsersQueryModule['useUpdateStaffUserMutation']
>['mutateAsync'];
type UpdateStaffUserRolesFn = ReturnType<
	StaffUsersQueryModule['useUpdateStaffUserRolesMutation']
>['mutateAsync'];
type UpdateStaffUserEmailFn = ReturnType<
	StaffUsersQueryModule['useUpdateStaffUserEmailMutation']
>['mutateAsync'];

const ROLE_ROW_DEFAULTS = {
	description: null,
	userAccountCount: null,
	isFullAccess: false,
	mayGive: true,
	icon: 'shield',
	iconTone: 'neutral',
};

const mocks = vi.hoisted(() => ({
	viewer:
		'full' as keyof typeof import('~/__tests__/support/staff-viewer').VIEWERS,
	toStaffUserDetails: vi.fn<StaffUsersQueryModule['toStaffUserDetails']>(),
	toAssignedStaffRoles: vi.fn<StaffUsersQueryModule['toAssignedStaffRoles']>(),
	toStaffRoleRows: vi.fn<StaffRolesQueryModule['toStaffRoleRows']>(),
	useStaffUserDetailsQuery:
		vi.fn<
			(
				...args: Parameters<StaffUsersQueryModule['useStaffUserDetailsQuery']>
			) => StubQueryResult
		>(),
	useStaffUserRolesQuery:
		vi.fn<
			(
				...args: Parameters<StaffUsersQueryModule['useStaffUserRolesQuery']>
			) => StubQueryResult
		>(),
	useStaffRolesQuery:
		vi.fn<
			(
				...args: Parameters<StaffRolesQueryModule['useStaffRolesQuery']>
			) => StubQueryResult
		>(),
	useUpdateStaffUserMutation:
		vi.fn<() => { mutateAsync: UpdateStaffUserFn; isPending: boolean }>(),
	useUpdateStaffUserRolesMutation:
		vi.fn<() => { mutateAsync: UpdateStaffUserRolesFn; isPending: boolean }>(),
	useUpdateStaffUserEmailMutation:
		vi.fn<() => { mutateAsync: UpdateStaffUserEmailFn; isPending: boolean }>(),
	updateStaffUser: vi.fn<UpdateStaffUserFn>(),
	updateStaffUserRoles: vi.fn<UpdateStaffUserRolesFn>(),
	updateStaffUserEmail: vi.fn<UpdateStaffUserEmailFn>(),
	invalidateQueries: vi.fn<QueryClient['invalidateQueries']>(),
	navigate: vi.fn<UseNavigateResult<string>>(),
	shouldLogoutForFailure: vi.fn<(error: unknown) => boolean>(() => false),
	displayLocalMutationFailure: vi
		.fn<MutationToastModule['displayLocalMutationFailure']>()
		.mockResolvedValue(undefined),
	toastSuccess:
		vi.fn<MutationToastModule['toastLocalMutationResult']['success']>(),
	toastError: vi.fn<MutationToastModule['toastLocalMutationResult']['error']>(),
	deferredRoleSearch: undefined as string | undefined,
	blockerResolver: {
		status: 'idle' as 'idle' | 'blocked',
		proceed: undefined as (() => void) | undefined,
		reset: undefined as (() => void) | undefined,
	},
	capturedShouldBlockFn: undefined as (() => boolean) | undefined,
	capturedEnableBeforeUnload: undefined as (() => boolean) | undefined,
}));

vi.mock('react', async (importOriginal) => {
	const actual = await importOriginal<typeof import('react')>();

	return {
		...actual,
		useDeferredValue: (value: string) => mocks.deferredRoleSearch ?? value,
	};
});

vi.mock('~/lib/permissions/use-staff-rights', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/permissions/use-staff-rights')>();
	const { VIEWERS } = await import('~/__tests__/support/staff-viewer');
	return {
		...actual,
		useStaffRights: () => ({
			...actual.toStaffRights(VIEWERS[mocks.viewer]),
			isReady: true,
		}),
	};
});

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: mocks.displayLocalMutationFailure,
	toastLocalMutationResult: {
		success: mocks.toastSuccess,
		error: mocks.toastError,
	},
}));

const getUserDetails = (userId: string) => ({
	id: userId,
	email: userId === USER_A ? 'alex@example.com' : 'bea@example.com',
	firstName: userId === USER_A ? 'Alex' : 'Bea',
	lastName: 'User',
	avatarUrl:
		userId === USER_A
			? 'https://example.com/avatar-a.png'
			: 'https://example.com/avatar-b.png',
	isFullAccess: userId === USER_A,
	// What the API answers: a full-access person is out of reach of a limited viewer.
	canBeChanged: !(userId === USER_A && mocks.viewer !== 'full'),
	roles: userId === USER_A ? ['Staff Owner'] : [],
	status: 'Active',
	displayName: userId === USER_A ? 'Alex User' : 'Bea User',
	createdAt: null,
	updatedAt: null,
});

type QueryState = {
	data?: unknown;
	error?: unknown;
	isPending: boolean;
	isSuccess: boolean;
	isError: boolean;
	isFetching: boolean;
	refetch: ReturnType<typeof vi.fn>;
};

import { buildSettledQueryResult } from '~/test-helpers/build-query-result';

const queryState = {
	activeUserId: USER_A,
	details: new Map<string, QueryState>(),
	roles: new Map<string, QueryState>(),
};

const setActiveUser = (userId: string) => {
	queryState.activeUserId = userId;
};

const setDetailState = (userId: string, overrides: Partial<QueryState>) => {
	queryState.details.set(userId, {
		...buildSettledQueryResult(),
		...overrides,
	});
};

const setRoleState = (userId: string, overrides: Partial<QueryState>) => {
	queryState.roles.set(userId, { ...buildSettledQueryResult(), ...overrides });
};

const getDetailState = (userId: string): QueryState =>
	queryState.details.get(userId) ??
	buildSettledQueryResult({ isSuccess: false, isPending: true });

const getRoleState = (userId: string): QueryState =>
	queryState.roles.get(userId) ??
	buildSettledQueryResult({ isSuccess: false, isPending: true });

vi.mock('@tanstack/react-router', () => ({
	createFileRoute: () => (options: Record<string, unknown>) => ({
		...options,
		options,
		useParams: () => ({
			userId: queryState.activeUserId,
		}),
		useNavigate: () => mocks.navigate,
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

		return createElement('a', { href, ...props }, children);
	},
	useBlocker: (opts: {
		shouldBlockFn: () => boolean;
		enableBeforeUnload?: () => boolean;
	}) => {
		mocks.capturedShouldBlockFn = opts.shouldBlockFn;
		mocks.capturedEnableBeforeUnload = opts.enableBeforeUnload;
		return mocks.blockerResolver;
	},
}));

vi.mock('@tanstack/react-query', () => ({
	useQueryClient: () => ({
		invalidateQueries: mocks.invalidateQueries,
	}),
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => {
			const resolvedKey = key.replace(/^(common|staff-users):/, '');
			const labels: TestLabelMap = {
				'back-to-user': 'Back to staff user',
				'email-address': 'Email address',
				'email-managed-separately': 'Email changes are managed separately.',
				'first-name': 'First name',
				'last-name': 'Last name',
				'avatar-url': 'Avatar URL',
				roles: 'Roles',
				search: 'Search',
				'search-roles': 'Search roles…',
				'list-no-match-search': 'Nothing matches your search.',
				'no-roles-available': 'No roles are available.',
				role: 'Role',
				status: 'Status',
				admin: 'Admin',
				user: 'User',
				'status-active': 'Active',
				'status-suspended': 'Suspended',
				cancel: 'Cancel',
				'save-changes': 'Save changes',
				'unknown-error': 'Unable to save staff user.',
				'staff-user-updated-success': 'Staff user updated successfully.',
				'edit-staff-user': 'Edit staff user',
				'invalid-url': 'Invalid URL',
				'previous-page': 'Previous page',
				'next-page': 'Next page',
				'page-n': 'Page',
				'change-email': 'Change email',
				'change-staff-user-email-description':
					'Send this user a new sign-in email address.',
				email: 'Email',
				'email-required': 'Email is required.',
				'invalid-email-address': 'Invalid email address',
				'update-staff-user-email-failed': "Unable to update this user's email.",
				'unsaved-changes-dialog-title': 'Leave without saving?',
				'unsaved-changes-dialog-description':
					'You have unsaved changes that will be lost if you leave this page.',
				'leave-page': 'Leave page',
				close: 'Close',
				'staff-user-identity-saved-roles-failed':
					'Identity saved, but role assignments failed to save.',
			};

			return labels[resolvedKey] ?? resolvedKey;
		},
		i18n: { language: 'en' },
	}),
}));

vi.mock('~/components/ui/input', () => ({
	Input: (props: React.ComponentProps<'input'>) =>
		createElement('input', props),
}));

vi.mock('~/components/ui/label', () => ({
	Label: ({ children, ...props }: React.ComponentProps<'label'>) =>
		createElement('label', props, children),
}));

vi.mock('~/components/ui/button', () => ({
	Button: ({
		children,
		loading,
		disabled,
		...props
	}: React.ComponentProps<'button'> & { loading?: boolean }) =>
		createElement(
			'button',
			{
				...props,
				disabled: disabled || loading,
				'aria-busy': loading || undefined,
			},
			children,
		),
}));

vi.mock('@radandevist/radan-ui/checkbox', () => ({
	Checkbox: ({
		checked,
		onCheckedChange,
		...props
	}: {
		checked?: boolean;
		onCheckedChange?: (checked: boolean) => void;
	} & React.ComponentProps<'input'>) =>
		createElement('input', {
			...props,
			type: 'checkbox',
			checked,
			onChange: () => onCheckedChange?.(!checked),
		}),
}));

vi.mock('@radandevist/radan-ui/switch', () => ({
	Switch: ({
		checked,
		onCheckedChange,
		...props
	}: {
		checked?: boolean;
		onCheckedChange?: (checked: boolean) => void;
	} & React.ComponentProps<'button'>) =>
		createElement('button', {
			...props,
			type: 'button',
			role: 'switch',
			'aria-checked': checked,
			onClick: () => onCheckedChange?.(!checked),
		}),
}));

vi.mock('~/components/ui/select', () => {
	const SelectContent = ({ children }: { children?: ReactNode }) =>
		createElement('div', null, children);
	const SelectItem = ({
		children,
		value,
	}: {
		children: ReactNode;
		value?: string;
	}) => createElement('option', { value }, children);
	const SelectTrigger = ({ children, ...props }: React.ComponentProps<'div'>) =>
		createElement('div', props, children);

	return {
		Select: ({
			children,
			value,
			onValueChange,
			disabled,
			...props
		}: {
			children: ReactNode;
			value?: string | null;
			onValueChange?: (value: string) => void;
			disabled?: boolean;
		}) => {
			const options: ReactNode[] = [];
			let triggerProps: React.ComponentProps<'div'> = {};
			const visit = (nodes: ReactNode) => {
				if (!nodes) {
					return;
				}
				for (const child of React.Children.toArray(nodes)) {
					if (!React.isValidElement(child)) {
						continue;
					}

					if (child.type === SelectItem) {
						options.push(child);
						continue;
					}

					if (child.type === SelectTrigger) {
						triggerProps = child.props as React.ComponentProps<'div'>;
					}

					visit((child.props as { children?: ReactNode }).children);
				}
			};
			visit(children);

			return createElement(
				'select',
				{
					...triggerProps,
					...props,
					value: value ?? '',
					disabled,
					onChange: (event: React.ChangeEvent<HTMLSelectElement>) =>
						onValueChange?.(event.target.value),
				},
				options,
			);
		},
		SelectContent,
		SelectItem,
		SelectTrigger,
		SelectValue: () => null,
	};
});

vi.mock('~/components/error-views/AppErrorView', () => ({
	AppErrorView: ({
		testId,
		title,
		description,
	}: {
		testId?: string;
		title: string;
		description?: string;
	}) =>
		createElement(
			'div',
			{ 'data-testid': testId ?? 'app-error-view' },
			description ? `${title} ${description}` : title,
		),
}));

vi.mock('~/components/error-views/LogoutRedirect', () => ({
	LogoutRedirect: () =>
		createElement('div', { 'data-testid': 'logout-redirect' }, 'logout'),
}));

vi.mock('~/components/error-views/View403', () => ({
	View403: () =>
		createElement('div', { 'data-testid': 'forbidden-view' }, 'forbidden'),
}));

vi.mock('~/lib/query/staff-users', () => ({
	// The route's query spec reads the router's declaration; this suite never
	// runs the loader, so the stub is never called.
	staffUsersApi: {
		details: {
			getKey: () => ['staffUsersApi.details'],
			getFetchOptions: () => ({
				queryKey: ['staffUsersApi.details'],
				queryFn: () => Promise.resolve({}),
			}),
		},
		roles: {
			getKey: () => ['staffUsersApi.roles'],
			getFetchOptions: () => ({
				queryKey: ['staffUsersApi.roles'],
				queryFn: () => Promise.resolve({}),
			}),
		},
	},
	invalidateStaffUsers: (queryClient: {
		invalidateQueries: (options: { queryKey: unknown[] }) => Promise<void>;
	}) => queryClient.invalidateQueries({ queryKey: ['staff', 'staff-users'] }),
	toStaffUserDetails: mocks.toStaffUserDetails,
	toAssignedStaffRoles: mocks.toAssignedStaffRoles,
	useStaffUserDetailsQuery: ({ userId }: { userId: string }) =>
		getDetailState(userId),
	useStaffUserRolesQuery: ({ userId }: { userId: string }) =>
		getRoleState(userId),
	useUpdateStaffUserMutation: mocks.useUpdateStaffUserMutation,
	useUpdateStaffUserRolesMutation: mocks.useUpdateStaffUserRolesMutation,
	useUpdateStaffUserEmailMutation: mocks.useUpdateStaffUserEmailMutation,
}));

vi.mock('~/lib/query/staff-roles', () => ({
	// The route's query spec reads the list declaration; this suite never runs
	// the loader, so the stub is never called.
	staffRolesApi: {
		list: {
			getKey: () => ['staffRolesApi.list'],
			getFetchOptions: () => ({
				queryKey: ['staffRolesApi.list'],
				queryFn: () => Promise.resolve({}),
			}),
		},
	},
	toStaffRoleRows: mocks.toStaffRoleRows,
	useStaffRolesQuery: mocks.useStaffRolesQuery,
}));

vi.mock('@org/shared-ts/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.shouldLogoutForFailure,
}));

import {
	renderRouteComponent,
	routeComponent,
} from '~/__tests__/support/render-route';

import { Route } from './$userId-edit';

const Component = routeComponent(Route);

describe('staff user edit route', () => {
	test('declares the staff-users i18n namespace', () => {
		expect(Route.options.staticData?.i18nNamespaces).toEqual(['staff-users']);
	});

	beforeEach(() => {
		vi.clearAllMocks();
		mocks.viewer = 'full';
		queryState.activeUserId = USER_A;
		queryState.details.clear();
		queryState.roles.clear();
		mocks.blockerResolver.status = 'idle';
		mocks.blockerResolver.proceed = undefined;
		mocks.blockerResolver.reset = undefined;
		mocks.capturedShouldBlockFn = undefined;
		mocks.capturedEnableBeforeUnload = undefined;
		mocks.deferredRoleSearch = undefined;
		mocks.navigate.mockResolvedValue(undefined);
		mocks.invalidateQueries.mockResolvedValue(undefined);
		mocks.shouldLogoutForFailure.mockReturnValue(false);
		mocks.useUpdateStaffUserMutation.mockReturnValue({
			mutateAsync: mocks.updateStaffUser,
			isPending: false,
		});
		mocks.useUpdateStaffUserRolesMutation.mockReturnValue({
			mutateAsync: mocks.updateStaffUserRoles,
			isPending: false,
		});
		mocks.useUpdateStaffUserEmailMutation.mockReturnValue({
			mutateAsync: mocks.updateStaffUserEmail,
			isPending: false,
		});

		mocks.toStaffUserDetails.mockImplementation((result) =>
			getUserDetails(result?.id ?? ''),
		);
		mocks.toAssignedStaffRoles.mockImplementation((payload) => {
			const roles = payload?.assignedRoles;
			if (!roles) {
				return [];
			}
			return roles.map((role) => ({
				id: role.id ?? '',
				name: role.id === 'role-1' ? 'Publishing' : 'Billing',
				description: null,
			}));
		});
		mocks.toStaffRoleRows.mockReturnValue([
			{ ...ROLE_ROW_DEFAULTS, id: 'role-1', name: 'Publishing' },
			{ ...ROLE_ROW_DEFAULTS, id: 'role-2', name: 'Billing' },
		]);

		setDetailState(USER_A, {
			data: {
				id: USER_A,
				email: 'alex@example.com',
			},
			isPending: false,
			isSuccess: true,
		});
		setRoleState(USER_A, {
			data: {
				assignedRoles: [
					{ id: 'role-1', name: 'Publishing', description: null },
				],
			},
			isPending: false,
			isSuccess: true,
		});
		mocks.useStaffRolesQuery.mockReturnValue(
			buildSettledQueryResult({
				data: {
					data: [
						{ id: 'role-1', name: 'Publishing', description: null },
						{ id: 'role-2', name: 'Billing', description: null },
					],
					nextCursor: null,
				},
			}),
		);
	});

	afterEach(() => {
		cleanup();
	});

	test('delays hydration until role data resolves, then fully hydrates identity and access fields even with zero assigned roles', async () => {
		setDetailState(USER_A, {
			data: { id: USER_A },
			isPending: true,
			isSuccess: false,
		});
		setRoleState(USER_A, {
			data: { assignedRoles: [] },
			isPending: false,
			isSuccess: true,
		});

		const rendered = renderRouteComponent(Route);
		expect(screen.getByTestId('staff-user-edit-loading')).toBeTruthy();

		setDetailState(USER_A, {
			data: { id: USER_A },
			isPending: false,
			isSuccess: true,
		});
		rendered.rerender(<Component />);

		// The zero-role case must still hydrate identity/access fields — it
		// must never fall back to the form's blank defaults (r5-F1).
		await waitFor(() => expect(screen.getByDisplayValue('Alex')).toBeTruthy());
		expect(screen.getByDisplayValue('User')).toBeTruthy();
		expect(
			screen.getByDisplayValue('https://example.com/avatar-a.png'),
		).toBeTruthy();
		expect(screen.getByDisplayValue('alex@example.com')).toBeTruthy();
		expect(screen.getByDisplayValue('Active')).toBeTruthy();
		expect(
			(screen.getByRole('checkbox', { name: 'Publishing' }) as HTMLInputElement)
				.checked,
		).toBe(false);
		expect(
			(screen.getByRole('checkbox', { name: 'Billing' }) as HTMLInputElement)
				.checked,
		).toBe(false);

		// Assignments stay empty through this final assertion — the r4 test's
		// mistake was swapping in non-empty data before asserting hydration.
		expect(
			(screen.getByRole('checkbox', { name: 'Publishing' }) as HTMLInputElement)
				.checked,
		).toBe(false);
		expect(
			(screen.getByRole('checkbox', { name: 'Billing' }) as HTMLInputElement)
				.checked,
		).toBe(false);
	});

	test('hydrates non-empty assignments once role data resolves', async () => {
		setRoleState(USER_A, {
			data: {
				assignedRoles: [
					{ id: 'role-1', name: 'Publishing', description: null },
					{ id: 'role-2', name: 'Billing', description: null },
				],
			},
			isPending: false,
			isSuccess: true,
		});

		renderRouteComponent(Route);

		await waitFor(() => {
			expect(
				(
					screen.getByRole('checkbox', {
						name: 'Publishing',
					}) as HTMLInputElement
				).checked,
			).toBe(true);
		});
		expect(
			(screen.getByRole('checkbox', { name: 'Billing' }) as HTMLInputElement)
				.checked,
		).toBe(true);
	});

	test('re-hydrates when the route param changes to a new user', async () => {
		const rendered = renderRouteComponent(Route);
		const findCheckbox = (name: string): HTMLInputElement =>
			rendered.getByRole('checkbox', { name }) as HTMLInputElement;

		setActiveUser(USER_B);
		setDetailState(USER_B, {
			data: {
				id: USER_B,
			},
			isPending: false,
			isSuccess: true,
		});
		setRoleState(USER_B, {
			data: {
				assignedRoles: [{ id: 'role-2', name: 'Billing', description: null }],
			},
			isPending: false,
			isSuccess: true,
		});
		rendered.rerender(<Component />);

		await waitFor(() => {
			expect(screen.getByDisplayValue('Bea')).toBeTruthy();
		});
		expect(findCheckbox('Publishing').checked).toBe(false);
		expect(findCheckbox('Billing').checked).toBe(true);
	});

	test('discards user A dirty edits when the route param transitions to user B', async () => {
		const rendered = renderRouteComponent(Route);
		const findCheckbox = (name: string): HTMLInputElement =>
			rendered.getByRole('checkbox', { name }) as HTMLInputElement;

		await waitFor(() => expect(screen.getByDisplayValue('Alex')).toBeTruthy());

		fireEvent.change(screen.getByDisplayValue('Alex'), {
			target: { value: 'Dirty Name' },
		});
		expect(screen.getByDisplayValue('Dirty Name')).toBeTruthy();

		setActiveUser(USER_B);
		setDetailState(USER_B, {
			data: { id: USER_B },
			isPending: false,
			isSuccess: true,
		});
		setRoleState(USER_B, {
			data: {
				assignedRoles: [{ id: 'role-2', name: 'Billing', description: null }],
			},
			isPending: false,
			isSuccess: true,
		});
		rendered.rerender(<Component />);

		await waitFor(() => expect(screen.getByDisplayValue('Bea')).toBeTruthy());
		expect(screen.queryByDisplayValue('Dirty Name')).toBeNull();
		expect(findCheckbox('Publishing').checked).toBe(false);
		expect(findCheckbox('Billing').checked).toBe(true);
	});

	test('renders loaded identity, access, and disabled contract fields', () => {
		renderRouteComponent(Route);

		expect(screen.getByTestId('staff-user-edit-page')).toBeTruthy();
		expect(
			screen.getByRole('heading', { name: 'Edit staff user' }),
		).toBeTruthy();
		expect(screen.getByDisplayValue('Alex')).toBeTruthy();
		expect(screen.getByDisplayValue('User')).toBeTruthy();
		expect(
			screen.getByDisplayValue('https://example.com/avatar-a.png'),
		).toBeTruthy();
		expect(screen.getByDisplayValue('Active')).toBeTruthy();
		expect(screen.getByLabelText('Status')).toHaveProperty('disabled', true);
		// r5-F5: no Security card — it only ever rendered an internal
		// contract-absence message as if it were product content. Matches on
		// the untranslated `security` key stem so this stays red even if a
		// future i18n label wording changes.
		expect(screen.queryByText(/security/i)).toBeNull();
		expect(screen.queryAllByRole('switch')).toHaveLength(0);
		expect(screen.getByDisplayValue('alex@example.com')).toHaveProperty(
			'disabled',
			true,
		);
		expect(screen.getByText('Publishing')).toBeTruthy();
		expect(screen.getByText('Billing')).toBeTruthy();
	});

	test('names the role search control with its visible label', () => {
		renderRouteComponent(Route);

		const search = screen.getByRole('textbox', { name: 'Search roles…' });
		const label = document.querySelector('label[for="staff-user-role-search"]');

		expect(label?.textContent).toBe('Search roles…');
		expect(label?.textContent).toBe(search.getAttribute('aria-label'));
	});

	test('shows the no-match message instead of the empty-catalogue message for an empty search result', async () => {
		setRoleState(USER_A, {
			data: { assignedRoles: [] },
			isPending: false,
			isSuccess: true,
		});
		mocks.toAssignedStaffRoles.mockReturnValue([]);
		mocks.toStaffRoleRows.mockReturnValue([]);
		mocks.useStaffRolesQuery.mockImplementation(() =>
			buildSettledQueryResult({
				data: {
					data: [],
					nextCursor: null,
				},
			}),
		);

		renderRouteComponent(Route);

		fireEvent.change(screen.getByTestId('staff-user-role-search'), {
			target: { value: 'Missing' },
		});

		await waitFor(() =>
			expect(mocks.useStaffRolesQuery).toHaveBeenCalledWith(
				expect.objectContaining({ q: 'Missing' }),
			),
		);
		expect(screen.getByText('Nothing matches your search.')).toBeTruthy();
		expect(screen.queryByText('No roles are available.')).toBeNull();
	});

	test('shows the no-match message alongside a preserved selected role when the server search returns no rows', async () => {
		mocks.useStaffRolesQuery.mockImplementation(({ q }: { q?: string }) =>
			buildSettledQueryResult({
				data: {
					data:
						q === 'Missing'
							? []
							: [
									{
										id: 'role-1',
										name: 'Publishing',
										description: null,
									},
								],
					nextCursor: null,
				},
			}),
		);

		renderRouteComponent(Route);

		fireEvent.change(screen.getByTestId('staff-user-role-search'), {
			target: { value: 'Missing' },
		});

		await waitFor(() =>
			expect(mocks.useStaffRolesQuery).toHaveBeenCalledWith(
				expect.objectContaining({ q: 'Missing' }),
			),
		);
		expect(screen.getByText('Nothing matches your search.')).toBeTruthy();
		expect(screen.getByRole('checkbox', { name: 'Publishing' })).toHaveProperty(
			'checked',
			true,
		);
		expect(screen.queryByText('No roles are available.')).toBeNull();
	});

	test('treats a whitespace-only role search as an empty query', () => {
		setRoleState(USER_A, {
			data: { assignedRoles: [] },
			isPending: false,
			isSuccess: true,
		});
		mocks.toAssignedStaffRoles.mockReturnValue([]);
		mocks.useStaffRolesQuery.mockReturnValue(
			buildSettledQueryResult({
				data: {
					data: [],
					nextCursor: null,
				},
			}),
		);

		renderRouteComponent(Route);

		fireEvent.change(screen.getByTestId('staff-user-role-search'), {
			target: { value: '   ' },
		});

		expect(mocks.useStaffRolesQuery).toHaveBeenLastCalledWith(
			expect.objectContaining({ q: undefined }),
		);
		expect(screen.getByText('No roles are available.')).toBeTruthy();
		expect(screen.queryByText('Nothing matches your search.')).toBeNull();
	});

	test('hides empty-state copy while a newer role search keystroke is still deferred', () => {
		setRoleState(USER_A, {
			data: { assignedRoles: [] },
			isPending: false,
			isSuccess: true,
		});
		mocks.toAssignedStaffRoles.mockReturnValue([]);
		mocks.deferredRoleSearch = '';
		mocks.useStaffRolesQuery.mockReturnValue(
			buildSettledQueryResult({
				data: {
					data: [],
					nextCursor: null,
				},
			}),
		);

		renderRouteComponent(Route);
		expect(screen.getByText('No roles are available.')).toBeTruthy();

		fireEvent.change(screen.getByTestId('staff-user-role-search'), {
			target: { value: 'Missing' },
		});

		expect(mocks.useStaffRolesQuery).toHaveBeenLastCalledWith(
			expect.objectContaining({ q: undefined }),
		);
		expect(screen.queryByText('No roles are available.')).toBeNull();
		expect(screen.queryByText('Nothing matches your search.')).toBeNull();
	});

	test('shows the empty-catalogue message when no roles exist and the search is empty', () => {
		setRoleState(USER_A, {
			data: { assignedRoles: [] },
			isPending: false,
			isSuccess: true,
		});
		mocks.toAssignedStaffRoles.mockReturnValue([]);
		mocks.toStaffRoleRows.mockReturnValue([]);
		mocks.useStaffRolesQuery.mockReturnValue(
			buildSettledQueryResult({
				data: {
					data: [],
					nextCursor: null,
				},
			}),
		);

		renderRouteComponent(Route);

		expect(screen.getByText('No roles are available.')).toBeTruthy();
		expect(screen.queryByText('Nothing matches your search.')).toBeNull();
	});

	test.each([
		['full', USER_A, true],
		['full', USER_B, true],
		['limited', USER_B, true],
		['limited', USER_A, false],
		['readOnly', USER_B, false],
	] as const)(
		'a %s viewer editing %s: the Change email button shows %s',
		(viewer, userId, shown) => {
			mocks.viewer = viewer;
			setActiveUser(userId);
			setDetailState(userId, {
				data: { id: userId },
				isPending: false,
				isSuccess: true,
			});
			setRoleState(userId, {
				data: { assignedRoles: [] },
				isPending: false,
				isSuccess: true,
			});

			renderRouteComponent(Route);

			expect(
				screen.queryByRole('button', { name: 'Change email' }) !== null,
			).toBe(shown);
		},
	);

	test.each([
		['full', USER_B, true, true, true],
		['updateOnly', USER_B, true, false, true],
		['rolesOnly', USER_B, false, true, true],
		['readOnly', USER_B, false, false, false],
		['limited', USER_A, false, false, false],
	] as const)(
		'a %s viewer editing %s: identity editable %s, roles editable %s, Save shown %s',
		(viewer, userId, identity, roles, save) => {
			mocks.viewer = viewer;
			setActiveUser(userId);
			setDetailState(userId, {
				data: { id: userId },
				isPending: false,
				isSuccess: true,
			});
			setRoleState(userId, {
				data: { assignedRoles: [] },
				isPending: false,
				isSuccess: true,
			});

			renderRouteComponent(Route);

			const name = userId === USER_A ? 'Alex' : 'Bea';
			expect(
				(screen.getByDisplayValue(name) as HTMLInputElement).disabled,
			).toBe(!identity);
			expect(
				(
					screen.getByRole('checkbox', {
						name: 'Publishing',
					}) as HTMLInputElement
				).disabled,
			).toBe(!roles);
			expect(
				screen.queryByRole('button', { name: 'Save changes' }) !== null,
			).toBe(save);
			// The reason shows at the top only when nothing at all can be changed.
			expect(screen.queryByTestId('edit-locked-note') !== null).toBe(!save);
		},
	);

	test('someone who may only change the e-mail does not read that nothing is available', () => {
		mocks.viewer = 'emailOnly';
		setActiveUser(USER_B);
		setDetailState(USER_B, {
			data: { id: USER_B },
			isPending: false,
			isSuccess: true,
		});
		setRoleState(USER_B, {
			data: { assignedRoles: [] },
			isPending: false,
			isSuccess: true,
		});

		renderRouteComponent(Route);

		expect(screen.queryByTestId('edit-locked-note')).toBeNull();
		expect(screen.getByRole('button', { name: 'Change email' })).toBeTruthy();
		expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
	});

	// users-auth-r6-F4: the disabled email field must have a real route to
	// the update-email endpoint, not just a "managed separately" dead end.
	test('the Change email button opens a dialog that updates the email via the dedicated mutation', async () => {
		mocks.updateStaffUserEmail.mockResolvedValue({ id: USER_A });

		renderRouteComponent(Route);

		fireEvent.click(screen.getByRole('button', { name: 'Change email' }));

		const dialog = within(screen.getByTestId('change-staff-user-email-dialog'));
		expect((dialog.getByLabelText('Email') as HTMLInputElement).value).toBe(
			'alex@example.com',
		);

		fireEvent.change(dialog.getByLabelText('Email'), {
			target: { value: 'alex-new@example.com' },
		});
		fireEvent.click(dialog.getByRole('button', { name: 'Save changes' }));

		await waitFor(() =>
			expect(mocks.updateStaffUserEmail).toHaveBeenCalledWith({
				userId: USER_A,
				email: 'alex-new@example.com',
			}),
		);
		expect(mocks.invalidateQueries).toHaveBeenCalled();
	});

	test('reaches and assigns a role beyond the first page', async () => {
		mocks.updateStaffUserRoles.mockResolvedValue({ id: USER_A });
		mocks.useStaffRolesQuery.mockImplementation(
			({ cursor }: { cursor?: string }) =>
				cursor === 'cursor-2'
					? buildSettledQueryResult({
							data: {
								data: [
									{
										id: 'role-101',
										name: 'Archive',
										description: null,
									},
								],
								nextCursor: null,
							},
						})
					: buildSettledQueryResult({
							data: {
								data: [
									{
										id: 'role-1',
										name: 'Publishing',
										description: null,
									},
								],
								nextCursor: 'cursor-2',
							},
						}),
		);

		renderRouteComponent(Route);

		fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
		await waitFor(() =>
			expect(screen.getByRole('checkbox', { name: 'Archive' })).toBeTruthy(),
		);
		fireEvent.click(screen.getByRole('checkbox', { name: 'Archive' }));
		fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

		await waitFor(() =>
			expect(mocks.updateStaffUserRoles).toHaveBeenCalledWith({
				userId: USER_A,
				roleIds: ['role-1', 'role-101'],
			}),
		);
		expect(mocks.useStaffRolesQuery).toHaveBeenCalledWith(
			expect.objectContaining({
				cursor: 'cursor-2',
			}),
		);
	});

	test('searches the server-side role catalogue beyond the current page', async () => {
		mocks.useStaffRolesQuery.mockImplementation(({ q }: { q?: string }) =>
			q === 'Archive'
				? buildSettledQueryResult({
						data: {
							data: [
								{
									id: 'role-101',
									name: 'Archive',
									description: null,
								},
							],
							nextCursor: null,
						},
					})
				: buildSettledQueryResult({
						data: {
							data: [
								{
									id: 'role-1',
									name: 'Publishing',
									description: null,
								},
							],
							nextCursor: 'cursor-2',
						},
					}),
		);

		renderRouteComponent(Route);

		fireEvent.change(screen.getByRole('textbox', { name: 'Search roles…' }), {
			target: { value: 'Archive' },
		});

		await waitFor(() =>
			expect(mocks.useStaffRolesQuery).toHaveBeenCalledWith(
				expect.objectContaining({
					q: 'Archive',
				}),
			),
		);
		expect(screen.getByRole('checkbox', { name: 'Archive' })).toBeTruthy();
	});

	test('does not offer the roles of the previous search while the next one loads', () => {
		const page = {
			data: {
				data: [{ id: 'role-2', name: 'Billing', description: null }],
				nextCursor: null,
			},
		};
		mocks.useStaffRolesQuery.mockReturnValue(buildSettledQueryResult(page));
		renderRouteComponent(Route);
		expect(screen.getByRole('checkbox', { name: 'Billing' })).toBeTruthy();
		cleanup();

		mocks.useStaffRolesQuery.mockReturnValue(
			buildSettledQueryResult({ ...page, isPlaceholderData: true }),
		);
		renderRouteComponent(Route);

		expect(screen.queryByRole('checkbox', { name: 'Billing' })).toBeNull();
	});

	test('remembers the label of a deselected off-page role after it leaves the fetched page', async () => {
		setRoleState(USER_A, {
			data: {
				assignedRoles: [{ id: 'role-101', name: 'Archive', description: null }],
			},
			isPending: false,
			isSuccess: true,
		});
		mocks.toAssignedStaffRoles.mockReturnValue([
			{ id: 'role-101', name: 'Archive', description: null },
		]);

		renderRouteComponent(Route);

		const archive = await screen.findByRole('checkbox', { name: 'Archive' });
		fireEvent.click(archive);

		// Once deselected, the off-page role leaves the rendered option list
		// (it is no longer selected and the fetched page never contained it).
		// Its remembered label must not resurface it as a ghost option.
		await waitFor(() =>
			expect(screen.queryByRole('checkbox', { name: 'Archive' })).toBeNull(),
		);
		expect(screen.getByRole('checkbox', { name: 'Publishing' })).toBeTruthy();
		expect(screen.getByRole('checkbox', { name: 'Billing' })).toBeTruthy();
	});

	test('does not return to the loading view once roles have loaded, even if the query goes transient', async () => {
		const rendered = renderRouteComponent(Route);
		await screen.findByDisplayValue('Alex');

		let catalogueCallCount = 0;
		const loadedCatalogue = {
			data: [
				{ id: 'role-1', name: 'Publishing', description: null },
				{ id: 'role-2', name: 'Billing', description: null },
			],
			nextCursor: null,
		};
		mocks.useStaffRolesQuery.mockImplementation(() => {
			catalogueCallCount += 1;
			if (catalogueCallCount === 1) {
				return buildSettledQueryResult({
					data: loadedCatalogue,
					isFetching: true,
				});
			}

			return buildSettledQueryResult({
				isPending: true,
				isSuccess: false,
				isFetching: true,
			});
		});

		rendered.rerender(<Component />);

		// A successful load happened earlier in this mount, so a later
		// transient pending/fetching state must keep the edit page visible
		// instead of flashing the loading view over the user's context.
		expect(screen.getByTestId('staff-user-edit-page')).toBeTruthy();
		expect(screen.queryByTestId('staff-user-edit-loading')).toBeNull();
	});

	test('preserves an assigned off-page role when another role is assigned', async () => {
		setRoleState(USER_A, {
			data: {
				assignedRoles: [{ id: 'role-101', name: 'Archive', description: null }],
			},
			isPending: false,
			isSuccess: true,
		});
		mocks.toAssignedStaffRoles.mockReturnValue([
			{ id: 'role-101', name: 'Archive', description: null },
		]);
		mocks.updateStaffUserRoles.mockResolvedValue({ id: USER_A });

		renderRouteComponent(Route);

		await waitFor(() =>
			expect(
				(
					screen.getByRole('checkbox', {
						name: 'Archive',
					}) as HTMLInputElement
				).checked,
			).toBe(true),
		);
		fireEvent.click(screen.getByRole('checkbox', { name: 'Billing' }));
		fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

		await waitFor(() =>
			expect(mocks.updateStaffUserRoles).toHaveBeenCalledWith({
				userId: USER_A,
				roleIds: ['role-101', 'role-2'],
			}),
		);
	});

	test('explicitly unassigns an off-page role', async () => {
		setRoleState(USER_A, {
			data: {
				assignedRoles: [{ id: 'role-101', name: 'Archive', description: null }],
			},
			isPending: false,
			isSuccess: true,
		});
		mocks.toAssignedStaffRoles.mockReturnValue([
			{ id: 'role-101', name: 'Archive', description: null },
		]);
		mocks.updateStaffUserRoles.mockResolvedValue({ id: USER_A });

		renderRouteComponent(Route);

		const archive = await screen.findByRole('checkbox', { name: 'Archive' });
		fireEvent.click(archive);
		fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

		await waitFor(() =>
			expect(mocks.updateStaffUserRoles).toHaveBeenCalledWith({
				userId: USER_A,
				roleIds: [],
			}),
		);
	});

	test('saves an intentional removal of all assigned roles', async () => {
		setRoleState(USER_A, {
			data: {
				assignedRoles: [
					{ id: 'role-1', name: 'Publishing', description: null },
					{ id: 'role-2', name: 'Billing', description: null },
				],
			},
			isPending: false,
			isSuccess: true,
		});
		mocks.toAssignedStaffRoles.mockReturnValue([
			{ id: 'role-1', name: 'Publishing', description: null },
			{ id: 'role-2', name: 'Billing', description: null },
		]);
		mocks.updateStaffUserRoles.mockResolvedValue({ id: USER_A });

		renderRouteComponent(Route);

		await waitFor(() =>
			expect(
				(
					screen.getByRole('checkbox', {
						name: 'Publishing',
					}) as HTMLInputElement
				).checked,
			).toBe(true),
		);
		fireEvent.click(screen.getByRole('checkbox', { name: 'Publishing' }));
		fireEvent.click(screen.getByRole('checkbox', { name: 'Billing' }));
		fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

		await waitFor(() =>
			expect(mocks.updateStaffUserRoles).toHaveBeenCalledWith({
				userId: USER_A,
				roleIds: [],
			}),
		);
	});

	test('blocks submit when a field fails validation', async () => {
		renderRouteComponent(Route);

		fireEvent.change(screen.getByLabelText('Avatar URL'), {
			target: { value: 'not-a-url' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

		await waitFor(() => expect(screen.getByText('Invalid URL')).toBeTruthy());
		expect(mocks.updateStaffUser).not.toHaveBeenCalled();
		expect(mocks.navigate).not.toHaveBeenCalled();
	});

	test('submits the main and role mutations with their separate bodies', async () => {
		mocks.updateStaffUser.mockResolvedValue({
			id: '11111111-1111-1111-1111-111111111111',
		});
		mocks.updateStaffUserRoles.mockResolvedValue({ id: USER_A });
		renderRouteComponent(Route);

		fireEvent.change(screen.getByLabelText('First name'), {
			target: { value: '  Alex Updated  ' },
		});
		fireEvent.click(screen.getByRole('checkbox', { name: 'Billing' }));
		fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

		await waitFor(() =>
			expect(mocks.updateStaffUser).toHaveBeenCalledWith({
				userId: '11111111-1111-1111-1111-111111111111',
				firstName: 'Alex Updated',
			}),
		);
		await waitFor(() =>
			expect(mocks.updateStaffUserRoles).toHaveBeenCalledWith({
				userId: '11111111-1111-1111-1111-111111111111',
				roleIds: ['role-1', 'role-2'],
			}),
		);
		await waitFor(() =>
			expect(mocks.navigate).toHaveBeenCalledWith({
				to: '/staff/staff-users/$userId',
				params: { userId: '11111111-1111-1111-1111-111111111111' },
			}),
		);
		expect(mocks.toastSuccess).toHaveBeenCalledOnce();
		expect(mocks.toastSuccess).toHaveBeenCalledWith(
			'Staff user updated successfully.',
		);
		expect(mocks.toastSuccess.mock.invocationCallOrder[0]).toBeLessThan(
			mocks.navigate.mock.invocationCallOrder[0],
		);
	});

	// users-auth-r1-F3: the OLD version of this test asserted
	// `expect(mocks.invalidateQueries).not.toHaveBeenCalled()` here — it
	// certified the exact data-integrity bug it should have caught (the
	// identity write commits durably while the UI reports total failure and
	// keeps showing stale cache). This version asserts the opposite: the
	// committed identity IS reflected, the failure is attributed to the
	// role step specifically, and a retry never resends the already-saved
	// identity write.
	test('reflects a committed identity write and preserves the pending role selection when the role update 422s after the identity PATCH succeeds', async () => {
		mocks.updateStaffUser.mockResolvedValue({
			id: '11111111-1111-1111-1111-111111111111',
		});
		mocks.updateStaffUserRoles.mockRejectedValue({
			status: 422,
			errors: { RoleIds: ['maxRolesPerUser exceeded'] },
		});
		renderRouteComponent(Route);

		fireEvent.change(screen.getByLabelText('First name'), {
			target: { value: 'Alex Updated' },
		});
		fireEvent.click(screen.getByRole('checkbox', { name: 'Billing' }));
		fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

		await waitFor(() => expect(mocks.updateStaffUserRoles).toHaveBeenCalled());
		expect(mocks.navigate).not.toHaveBeenCalled();
		expect(mocks.toastSuccess).not.toHaveBeenCalled();
		expect(mocks.toastError).toHaveBeenCalledOnce();

		// The identity write already committed in the database — the UI must
		// invalidate/refetch it rather than silently show stale cache while
		// claiming nothing saved.
		await waitFor(() => expect(mocks.invalidateQueries).toHaveBeenCalled());

		// The failure message must say part of the save succeeded, not just
		// a generic failure that implies nothing happened.
		expect(
			screen.getByText('Identity saved, but role assignments failed to save.'),
		).toBeTruthy();

		// The unsaved role selection must survive the partial failure.
		expect(
			(screen.getByRole('checkbox', { name: 'Billing' }) as HTMLInputElement)
				.checked,
		).toBe(true);
		expect(
			(
				screen.getByRole('button', {
					name: 'Save changes',
				}) as HTMLButtonElement
			).disabled,
		).toBe(false);

		// A retry must not resend the already-committed identity write.
		mocks.updateStaffUser.mockClear();
		mocks.updateStaffUserRoles.mockResolvedValue({ id: USER_A });
		fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

		await waitFor(() =>
			expect(mocks.updateStaffUserRoles).toHaveBeenCalledTimes(2),
		);
		expect(mocks.updateStaffUser).not.toHaveBeenCalled();
	});

	test('toasts a failed save once and stays on the edit route', async () => {
		mocks.updateStaffUser.mockRejectedValue(new Error('save failed'));
		renderRouteComponent(Route);

		fireEvent.change(screen.getByLabelText('First name'), {
			target: { value: 'Updated' },
		});
		fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

		await waitFor(() =>
			expect(mocks.displayLocalMutationFailure).toHaveBeenCalledOnce(),
		);
		expect(mocks.displayLocalMutationFailure).toHaveBeenCalledWith(
			expect.any(Error),
			'Unable to save staff user.',
		);
		expect(screen.queryByRole('alert')).toBeNull();
		expect(mocks.navigate).not.toHaveBeenCalled();
	});

	// users-auth-r1-F4: this route computed and displayed `isDirty` but had
	// no `useBlocker`, so Back/Cancel/route navigation discarded dirty edits
	// with no confirmation.
	// The in-app dialog and the browser's reload prompt answer from one predicate.
	const guardsLeaving = () => {
		const blocks = mocks.capturedShouldBlockFn?.();
		expect(mocks.capturedEnableBeforeUnload?.()).toBe(blocks);
		return blocks;
	};

	test('the leave guard asks for typed text only: not untouched, not erased, typed again after a save is asked again', async () => {
		mocks.updateStaffUser.mockResolvedValue({ id: USER_A });
		renderRouteComponent(Route);

		expect(guardsLeaving()).toBe(false);

		const initialValue = (
			screen.getByLabelText('First name') as HTMLInputElement
		).value;
		fireEvent.change(screen.getByLabelText('First name'), {
			target: { value: 'Dirty Name' },
		});
		expect(guardsLeaving()).toBe(true);

		const field = screen.getByLabelText('First name') as HTMLInputElement;
		const typedValue = field.value;
		fireEvent.change(field, { target: { value: initialValue } });
		expect(guardsLeaving()).toBe(false);
		fireEvent.change(field, { target: { value: typedValue } });
		expect(guardsLeaving()).toBe(true);

		fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));

		await waitFor(() => expect(mocks.navigate).toHaveBeenCalled());
		expect(guardsLeaving()).toBe(false);
	});

	test('shows the unsaved-changes confirm dialog when the router blocks navigation, and Leave page proceeds', () => {
		const proceed = vi.fn<() => void>();
		const reset = vi.fn<() => void>();
		mocks.blockerResolver.status = 'blocked';
		mocks.blockerResolver.proceed = proceed;
		mocks.blockerResolver.reset = reset;

		renderRouteComponent(Route);

		expect(screen.getByText('Leave without saving?')).toBeTruthy();
		fireEvent.click(screen.getByRole('button', { name: 'Leave page' }));
		expect(proceed).toHaveBeenCalled();
		expect(reset).not.toHaveBeenCalled();
	});

	test('cancelling the unsaved-changes confirm dialog calls reset, not proceed', () => {
		const proceed = vi.fn<() => void>();
		const reset = vi.fn<() => void>();
		mocks.blockerResolver.status = 'blocked';
		mocks.blockerResolver.proceed = proceed;
		mocks.blockerResolver.reset = reset;

		renderRouteComponent(Route);

		const dialog = screen.getByRole('alertdialog');
		fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
		expect(reset).toHaveBeenCalled();
		expect(proceed).not.toHaveBeenCalled();
	});

	test('a dirty change-email dialog blocks Escape/backdrop/Cancel close and discards only after confirming', () => {
		renderRouteComponent(Route);

		fireEvent.click(screen.getByRole('button', { name: 'Change email' }));
		const dialog = within(screen.getByTestId('change-staff-user-email-dialog'));
		fireEvent.change(dialog.getByLabelText('Email'), {
			target: { value: 'alex-new@example.com' },
		});

		fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));

		// The drawer must still be open — Cancel on a dirty email edit must
		// not discard it silently.
		expect(screen.getByTestId('change-staff-user-email-dialog')).toBeTruthy();
		expect(screen.getByText('Leave without saving?')).toBeTruthy();

		fireEvent.click(screen.getByRole('button', { name: 'Leave page' }));
		expect(screen.queryByTestId('change-staff-user-email-dialog')).toBeNull();
	});

	test('a pristine change-email dialog closes immediately on Cancel with no confirmation', () => {
		renderRouteComponent(Route);

		fireEvent.click(screen.getByRole('button', { name: 'Change email' }));
		fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

		expect(screen.queryByTestId('change-staff-user-email-dialog')).toBeNull();
		expect(screen.queryByText('Leave without saving?')).toBeNull();
	});
});
