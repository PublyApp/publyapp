/**
 * @vitest-environment jsdom
 */
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { RolePickerOption } from '~/components/roles/role-picker-options';
import type { useTenantRolePickerQuery } from '~/lib/query/tenant-roles';
import type { TestLabelMap } from '~/lib/testing/test-label-map';
import { stubHookResult } from '~/test-helpers/stub-hook-result';

const mocks = vi.hoisted(() => ({
	useTenantRolePickerQuery: vi.fn<typeof useTenantRolePickerQuery>(),
}));

vi.mock('~/lib/query/tenant-roles', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useTenantRolePickerQuery: mocks.useTenantRolePickerQuery,
}));

const LABELS: TestLabelMap = {
	'invite-owner-role-reason': 'Only a member with full access can grant it',
	'common:unable-to-load-roles': 'Unable to load roles.',
	'common:default-role-name': 'Default role',
	'search-roles': 'Search roles',
	'role-picker-load-more': 'Load more',
	'role-picker-remove': 'Remove',
	'roles-selected-count': 'selected',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => LABELS[key] ?? key,
	}),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { InviteRolesField } from './_invite-roles-field';

const role = (id: string, name: string, isFullAccess = false) => ({
	id,
	name,
	description: null,
	isDefault: false,
	isFullAccess,
	userAccountCount: 0,
	permissionsCount: 0,
});

const pageOf = (
	rows: ReturnType<typeof role>[],
	nextCursor: string | null = null,
) =>
	stubHookResult<typeof useTenantRolePickerQuery>({
		data: { rows, nextCursor },
		isPending: false,
		isError: false,
		isPlaceholderData: false,
	});

const Harness = ({ isActorFullAccess }: { isActorFullAccess: boolean }) => {
	const methods = useForm<{ roles: RolePickerOption[] }>({
		defaultValues: { roles: [] },
	});
	const roles = useWatch({ control: methods.control, name: 'roles' });

	return (
		<FormProvider {...methods}>
			<InviteRolesField
				tenantId="t1"
				name="roles"
				label="Roles"
				isActorFullAccess={isActorFullAccess}
			/>
			<output data-testid="picked">{roles.map((r) => r.id).join(',')}</output>
		</FormProvider>
	);
};

beforeEach(() => {
	mocks.useTenantRolePickerQuery.mockReturnValue(
		pageOf([role('r1', 'Editors'), role('r2', 'Owner', true)]),
	);
});

afterEach(() => {
	cleanup();
	mocks.useTenantRolePickerQuery.mockReset();
});

describe('InviteRolesField', () => {
	test('searches the server with the first-page variables and the typed text', async () => {
		render(<Harness isActorFullAccess />);

		expect(mocks.useTenantRolePickerQuery).toHaveBeenCalledWith(
			expect.objectContaining({
				tenantId: 't1',
				size: 20,
				sortId: 'name',
				cursor: undefined,
			}),
		);
		fireEvent.change(screen.getByRole('combobox'), {
			target: { value: ' pro ' },
		});

		await waitFor(() =>
			expect(mocks.useTenantRolePickerQuery).toHaveBeenLastCalledWith(
				expect.objectContaining({ q: 'pro' }),
			),
		);
	});

	test('a pick is stored as an option and shown as a chip', async () => {
		render(<Harness isActorFullAccess />);
		await userEvent.setup().click(screen.getByRole('combobox'));

		await userEvent.setup().click(screen.getByText('Editors'));

		await waitFor(() =>
			expect(screen.getByTestId('picked').textContent).toBe('r1'),
		);
		expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy();
	});

	test('the Owner role is visible but locked, with the reason, for a non-owner', async () => {
		render(<Harness isActorFullAccess={false} />);
		await userEvent.setup().click(screen.getByRole('combobox'));

		const owner = screen.getByTestId('role-picker-option-r2');
		expect(owner.textContent).toContain(
			'Only a member with full access can grant it',
		);
		await userEvent.setup().click(owner);
		expect(screen.getByTestId('picked').textContent).toBe('');
	});

	test('an Owner can grant the Owner role', async () => {
		render(<Harness isActorFullAccess />);
		await userEvent.setup().click(screen.getByRole('combobox'));

		await userEvent.setup().click(screen.getByTestId('role-picker-option-r2'));

		await waitFor(() =>
			expect(screen.getByTestId('picked').textContent).toBe('r2'),
		);
	});

	test('« Load more » asks for the next cursor', async () => {
		mocks.useTenantRolePickerQuery.mockImplementation((variables) =>
			variables.cursor === 'c2'
				? pageOf([role('r3', 'Viewers')])
				: pageOf([role('r1', 'Editors')], 'c2'),
		);
		render(<Harness isActorFullAccess />);
		await userEvent.setup().click(screen.getByRole('combobox'));

		await userEvent.setup().click(screen.getByText('Load more'));

		await waitFor(() => expect(screen.getByText('Viewers')).toBeTruthy());
		expect(screen.getByText('Editors')).toBeTruthy();
	});

	test('shows the API cause when the roles cannot be loaded', () => {
		mocks.useTenantRolePickerQuery.mockReturnValue(
			stubHookResult<typeof useTenantRolePickerQuery>({
				data: undefined,
				isPending: false,
				isError: true,
				error: { status: 503, detail: 'Roles are down' },
			}),
		);
		render(<Harness isActorFullAccess />);

		expect(screen.getByText('Roles are down')).toBeTruthy();
	});
});
