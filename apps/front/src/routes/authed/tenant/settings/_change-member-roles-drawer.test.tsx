/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { RolePickerOption } from '~/components/roles/role-picker-options';
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

type ChangeInput = { tenantId: string; userId: string; roleIds: string[] };

const mocks = vi.hoisted(() => ({
	change: vi.fn<(input: ChangeInput) => Promise<void>>(),
	isOwnRow: undefined as boolean | undefined,
	fieldActorFullAccess: undefined as boolean | undefined,
}));

vi.mock('~/lib/query/tenant-members', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useTenantChangeRolesMutation: (isOwnRow: boolean) => {
		mocks.isOwnRow = isOwnRow;

		return { mutateAsync: mocks.change, isPending: false };
	},
}));

const REVIEWERS: RolePickerOption = {
	id: 'role-2',
	label: 'Reviewers',
	description: null,
};

// The picker is pinned in its own suite: buttons stand in for it.
vi.mock('./_member-roles-field', async () => {
	const { useFormContext, useWatch } = await import('react-hook-form');

	return {
		MemberRolesField: ({
			isActorFullAccess,
			hint,
		}: {
			isActorFullAccess: boolean;
			hint?: string;
		}) => {
			mocks.fieldActorFullAccess = isActorFullAccess;
			const { setValue, control } = useFormContext();
			const roles = useWatch({ control, name: 'roles' }) as RolePickerOption[];

			return (
				<div>
					<p>{hint}</p>
					<span data-testid="chips">{roles.map((r) => r.label).join(',')}</span>
					<button
						type="button"
						onClick={() =>
							setValue('roles', [REVIEWERS], { shouldDirty: true })
						}
					>
						pick
					</button>
					<button
						type="button"
						onClick={() => setValue('roles', [], { shouldDirty: true })}
					>
						clear
					</button>
				</div>
			);
		},
	};
});

const LABELS: TestLabelMap = {
	'member-change-roles': 'Change roles',
	'member-roles-required': 'At least one role is required.',
	'common:save': 'Save',
	'common:cancel': 'Cancel',
	'common:leave-page': 'Leave page',
	'common:unsaved-changes-dialog-title': 'Leave without saving?',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => LABELS[key] ?? key }),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { ChangeMemberRolesDrawer } from './_change-member-roles-drawer';

const MEMBER: StaffTenantUserRow = {
	id: 'user-1',
	userAccountId: 'account-1',
	firstName: 'Ada',
	lastName: 'Lovelace',
	email: 'ada@acme.example',
	isFullAccess: false,
	roles: ['Editors'],
	roleIds: ['role-1'],
	status: 'Active',
	avatarUrl: null,
	displayName: 'Ada Lovelace',
};

const renderDrawer = (isOwnRow = false, isActorFullAccess = true) => {
	const onOpenChange = vi.fn<(isOpen: boolean) => void>();
	render(
		<ChangeMemberRolesDrawer
			member={MEMBER}
			tenantId="t1"
			tenantName="Acme"
			isOwnRow={isOwnRow}
			isActorFullAccess={isActorFullAccess}
			onOpenChange={onOpenChange}
		/>,
	);

	return onOpenChange;
};

afterEach(() => {
	cleanup();
	mocks.change.mockReset();
});

describe('ChangeMemberRolesDrawer', () => {
	test("starts from the member's current roles", () => {
		renderDrawer();

		expect(screen.getByTestId('chips').textContent).toBe('Editors');
	});

	test('saves the whole new role set in one call, then closes', async () => {
		mocks.change.mockResolvedValue(undefined);
		const onOpenChange = renderDrawer();
		const user = userEvent.setup();

		await user.click(screen.getByRole('button', { name: 'pick' }));
		await user.click(screen.getByRole('button', { name: 'Save' }));

		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(mocks.change).toHaveBeenCalledWith({
			tenantId: 't1',
			userId: 'user-1',
			roleIds: ['role-2'],
		});
	});

	test('refuses an empty selection without calling the API', async () => {
		const onOpenChange = renderDrawer();
		const user = userEvent.setup();

		await user.click(screen.getByRole('button', { name: 'clear' }));
		await user.click(screen.getByRole('button', { name: 'Save' }));

		expect(mocks.change).not.toHaveBeenCalled();
		expect(onOpenChange).not.toHaveBeenCalled();
		expect(
			await screen.findAllByText('At least one role is required.'),
		).not.toHaveLength(0);
	});

	test('a refused save keeps the drawer open', async () => {
		mocks.change.mockRejectedValue(new Error('refused'));
		const onOpenChange = renderDrawer();
		const user = userEvent.setup();

		await user.click(screen.getByRole('button', { name: 'Save' }));

		await waitFor(() => expect(mocks.change).toHaveBeenCalled());
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	test('cancel closes at once when nothing changed, and asks first when dirty', async () => {
		const onOpenChange = renderDrawer();
		const user = userEvent.setup();

		await user.click(screen.getByRole('button', { name: 'pick' }));
		await user.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(onOpenChange).not.toHaveBeenCalled();
		await user.click(await screen.findByRole('button', { name: 'Leave page' }));
		expect(onOpenChange).toHaveBeenCalledWith(false);

		cleanup();
		const clean = renderDrawer();
		await user.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(clean).toHaveBeenCalledWith(false);
	});

	test('a non-Owner editing their own roles gets the Owner role locked, like on any row', () => {
		renderDrawer(true, false);
		expect(mocks.fieldActorFullAccess).toBe(false);
		cleanup();

		renderDrawer(true, true);
		expect(mocks.fieldActorFullAccess).toBe(true);
	});

	test("tells the mutation when the row is the actor's own", () => {
		renderDrawer(true);

		expect(mocks.isOwnRow).toBe(true);
	});
});
