import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	renderHook,
	waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, useState, type ReactNode } from 'react';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { useStaffTenantRolesQuery } from '~/lib/query/staff-tenant-roles';
import { stubHookResult } from '~/test-helpers/stub-hook-result';

const mocks = vi.hoisted(() => ({
	useStaffTenantRolesQuery: vi.fn<typeof useStaffTenantRolesQuery>(),
	shouldLogoutForFailure: vi.fn<(failure: unknown) => boolean>(() => false),
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) =>
			({
				roles: 'Roles',
				'search-roles': 'Search roles',
				'role-picker-load-more': 'Load more',
				'no-roles-available': 'No roles are available.',
				'unable-to-load-roles': 'Unable to load roles.',
				'roles-selected-count': 'selected',
				'common:default-role-name': 'Profil par défaut',
			})[key] ?? key,
	}),
}));

vi.mock('~/components/error-views/LogoutRedirect', () => ({
	LogoutRedirect: () =>
		createElement(
			'div',
			{ 'data-testid': 'invite-role-logout-redirect' },
			'logout',
		),
}));

vi.mock('~/lib/query/staff-tenant-roles', () => ({
	// The route's query spec reads the factory object; this suite never runs
	// the loader, so the stub stays inert.
	staffTenantRolesApi: {
		list: { getKey: () => ['staff', 'staff-tenants', 'roles', 'list'] },
	},
	useStaffTenantRolesQuery: mocks.useStaffTenantRolesQuery,
	toStaffTenantRoleRows: (items: unknown[]) =>
		Array.isArray(items) ? items : [],
}));

vi.mock('~/lib/should-logout-for-failure', () => ({
	shouldLogoutForFailure: mocks.shouldLogoutForFailure,
}));

import { InviteRoleSelect } from './_invite-role-select';
import { useInviteRoleSource } from './_use-invite-role-source';

type RolesQueryResult = ReturnType<typeof useStaffTenantRolesQuery>;

const pageOf = (rows: unknown[], nextCursor?: string): RolesQueryResult =>
	stubHookResult<typeof useStaffTenantRolesQuery>({
		data: { data: rows, nextCursor },
		isPending: false,
		isError: false,
	});

const errorPage = (error: {
	status: number;
	title: string;
	detail: string;
}): RolesQueryResult =>
	stubHookResult<typeof useStaffTenantRolesQuery>({
		data: undefined,
		error: { ...error, responseStatusCode: error.status },
		isPending: false,
		isError: true,
	});

const emptyEnvelopePage = (): RolesQueryResult =>
	stubHookResult<typeof useStaffTenantRolesQuery>({
		data: { data: [], nextCursor: undefined },
		isPending: false,
		isError: false,
	});

// A failed *refetch* keeps the last good data (TanStack v5 flips
// `status: 'error'` without clearing `data`); the widget must keep showing
// the rows and the « no roles » message instead of blanking what was loaded.
const staleErrorPage = (rows: unknown[]): RolesQueryResult =>
	stubHookResult<typeof useStaffTenantRolesQuery>({
		data: { data: rows, nextCursor: undefined },
		error: {
			status: 503,
			title: 'Service Unavailable',
			detail: 'Service Unavailable',
			responseStatusCode: 503,
		},
		isPending: false,
		isError: true,
	});

const TestForm = () => {
	const [client] = useState(() => new QueryClient());
	const methods = useForm({ defaultValues: { roleIds: [] as string[] } });
	const roleIds = useWatch({ control: methods.control, name: 'roleIds' });
	return (
		<QueryClientProvider client={client}>
			<FormProvider {...methods}>
				<InviteRoleSelect tenantId="tenant-1" name="roleIds" label="Roles" />
				<output data-testid="selected-role-ids">{roleIds.join(',')}</output>
			</FormProvider>
		</QueryClientProvider>
	);
};

afterEach(() => {
	cleanup();
});

beforeEach(() => {
	mocks.useStaffTenantRolesQuery.mockReset();
	mocks.useStaffTenantRolesQuery.mockReturnValue(
		pageOf([
			{ id: 'role-1', name: 'Default role', isDefault: true },
			{ id: 'role-2', name: 'Reviewers', isDefault: false },
		]),
	);
});

const openPicker = () => userEvent.setup().click(screen.getByRole('combobox'));

describe('InviteRoleSelect', () => {
	test('the previous search is not offered while the next one loads', () => {
		mocks.useStaffTenantRolesQuery.mockReturnValue(
			stubHookResult<typeof useStaffTenantRolesQuery>({
				data: {
					data: [{ id: 'role-1', name: 'Reviewers' }],
					nextCursor: 'c2',
				},
				isPending: false,
				isError: false,
				isPlaceholderData: true,
			}),
		);
		const { result } = renderHook(() => useInviteRoleSource('tenant-1'), {
			wrapper: ({ children }: { children: ReactNode }) =>
				createElement(
					QueryClientProvider,
					{ client: new QueryClient() },
					children,
				),
		});

		expect(result.current.options).toEqual([]);
		expect(result.current.status).toBe('pending');
	});

	test('queries with the paginated page size and no cursor on first load', () => {
		render(<TestForm />);

		expect(mocks.useStaffTenantRolesQuery).toHaveBeenCalledWith(
			expect.objectContaining({ size: 20, cursor: undefined }),
		);
	});

	test('picking a role stores its id and shows a chip', async () => {
		render(<TestForm />);
		await openPicker();

		await userEvent.setup().click(screen.getByText('Reviewers'));

		await waitFor(() =>
			expect(screen.getByTestId('selected-role-ids').textContent).toBe(
				'role-2',
			),
		);
		expect(
			screen.getByRole('button', { name: 'role-picker-remove' }),
		).toBeTruthy();
	});

	test('renders the translated default role name in the list and the chip', async () => {
		render(<TestForm />);
		await openPicker();

		expect(screen.getByText('Profil par défaut')).toBeTruthy();
		expect(screen.queryByText('Default role')).toBeNull();

		await userEvent.setup().click(screen.getByText('Profil par défaut'));

		await waitFor(() =>
			expect(screen.getByTestId('selected-role-ids').textContent).toBe(
				'role-1',
			),
		);
		expect(screen.queryByText('Default role')).toBeNull();
	});

	test('passes a trimmed search term as q', async () => {
		render(<TestForm />);

		fireEvent.change(screen.getByRole('combobox'), {
			target: { value: '  rev  ' },
		});

		await waitFor(() =>
			expect(mocks.useStaffTenantRolesQuery).toHaveBeenLastCalledWith(
				expect.objectContaining({ q: 'rev' }),
			),
		);
	});

	test('« Load more » asks for the server cursor and keeps the rows already shown', async () => {
		mocks.useStaffTenantRolesQuery.mockImplementation(
			(variables: { cursor?: string }) =>
				variables.cursor === 'cursor-page-2'
					? pageOf([{ id: 'p2', name: 'B', isDefault: false }])
					: pageOf(
							[{ id: 'p1', name: 'A', isDefault: false }],
							'cursor-page-2',
						),
		);

		render(<TestForm />);
		await openPicker();
		await userEvent.setup().click(screen.getByText('Load more'));

		await waitFor(() =>
			expect(mocks.useStaffTenantRolesQuery).toHaveBeenLastCalledWith(
				expect.objectContaining({ cursor: 'cursor-page-2' }),
			),
		);
		expect(screen.getByText('A')).toBeTruthy();
		expect(screen.getByText('B')).toBeTruthy();
		expect(screen.queryByText('Load more')).toBeNull();
	});

	test('keeps chip labels for selections that leave the loaded page', async () => {
		mocks.useStaffTenantRolesQuery.mockImplementation(
			(variables: { q?: string }) =>
				variables.q === 'other'
					? pageOf([{ id: 'other', name: 'Other', isDefault: false }])
					: pageOf([{ id: 'keep-me', name: 'Kept Role', isDefault: false }]),
		);

		render(<TestForm />);
		await openPicker();
		await userEvent.setup().click(screen.getByText('Kept Role'));
		await waitFor(() =>
			expect(screen.getByTestId('selected-role-ids').textContent).toBe(
				'keep-me',
			),
		);

		fireEvent.change(screen.getByRole('combobox'), {
			target: { value: 'other' },
		});
		await waitFor(() => expect(screen.getByText('Other')).toBeTruthy());

		expect(
			document.querySelector('[role=toolbar] > div')?.textContent,
		).toContain('Kept Role');
	});

	// Fatal-error render gate (tenants.tsx pattern): a session-killing failure
	// short-circuits to the logout redirect; a non-fatal one keeps the picker.
	test('renders LogoutRedirect when the role query fails fatally (401)', () => {
		mocks.useStaffTenantRolesQuery.mockReturnValue(
			errorPage({
				status: 401,
				title: 'Unauthorized',
				detail: 'Session expired',
			}),
		);
		mocks.shouldLogoutForFailure.mockReturnValue(true);

		render(<TestForm />);

		expect(screen.getByTestId('invite-role-logout-redirect')).toBeTruthy();
		expect(screen.queryByRole('combobox')).toBeNull();
	});

	test('a server error reads as the translated sentence, not the API status text', () => {
		mocks.useStaffTenantRolesQuery.mockReturnValue(
			errorPage({
				status: 500,
				title: 'Internal Server Error',
				detail: 'Internal Server Error',
			}),
		);

		render(<TestForm />);

		expect(screen.getByText('Unable to load roles.')).toBeTruthy();
		expect(screen.queryByText('Internal Server Error')).toBeNull();
	});

	test('shows the failure under the field and keeps the picker when it is not fatal (403)', () => {
		mocks.useStaffTenantRolesQuery.mockReturnValue(
			errorPage({ status: 403, title: 'Forbidden', detail: 'Forbidden' }),
		);
		mocks.shouldLogoutForFailure.mockReturnValue(false);

		render(<TestForm />);

		expect(screen.queryByTestId('invite-role-logout-redirect')).toBeNull();
		expect(screen.getByRole('combobox')).toBeTruthy();
		expect(screen.getByText('Forbidden')).toBeTruthy();
	});

	test('keeps the loaded role rows when a background refetch fails', async () => {
		mocks.useStaffTenantRolesQuery.mockReturnValue(
			staleErrorPage([
				{ id: 'role-1', name: 'Default role', isDefault: true },
				{ id: 'role-2', name: 'Reviewers', isDefault: false },
			]),
		);
		mocks.shouldLogoutForFailure.mockReturnValue(false);

		render(<TestForm />);
		await openPicker();

		expect(screen.getByText('Reviewers')).toBeTruthy();
		expect(screen.queryByText('No roles are available.')).toBeNull();
	});

	test('shows the no-roles message when the query resolves with zero roles', async () => {
		mocks.useStaffTenantRolesQuery.mockReturnValue(emptyEnvelopePage());

		render(<TestForm />);
		await openPicker();

		expect(screen.getByText(/No roles are available/)).toBeTruthy();
	});

	test('Enter right after typing, before the results arrive, picks nothing', async () => {
		render(<TestForm />);
		const user = userEvent.setup();

		await user.click(screen.getByRole('combobox'));
		await user.keyboard('rev{Enter}');

		expect(screen.getByTestId('selected-role-ids').textContent).toBe('');
	});

	test('a role found in another picker keeps its name in the pickers of rows added later', () => {
		const queryClient = new QueryClient();
		queryClient.setQueryData(
			[
				'staff',
				'staff-tenants',
				'roles',
				'list',
				{ tenantId: 'tenant-1', q: 'zeb' },
			],
			{ data: [{ id: 'zebra-id', name: 'Zebra', isDefault: false }] },
		);
		mocks.useStaffTenantRolesQuery.mockReturnValue(pageOf([]));
		const { result } = renderHook(() => useInviteRoleSource('tenant-1'), {
			wrapper: ({ children }: { children: ReactNode }) =>
				createElement(QueryClientProvider, { client: queryClient }, children),
		});

		expect(result.current.toSelected(['zebra-id'])[0]?.label).toBe('Zebra');
	});
});
