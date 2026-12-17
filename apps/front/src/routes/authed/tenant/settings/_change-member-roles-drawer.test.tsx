/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { RolePickerOption } from '~/components/roles/role-picker-options';
import type { StaffTenantUserRow } from '~/lib/query/staff-tenant-users';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

type ChangeInput = {
	tenantId: string;
	userId: string;
	roleIds: string[];
	expectedRoleIds: string[];
};

const mocks = vi.hoisted(() => ({
	change: vi.fn<(input: ChangeInput) => Promise<void>>(),
	toastError: vi.fn<(message: string) => void>(),
	actorUserId: undefined as string | null | undefined,
	fieldActorFullAccess: undefined as boolean | undefined,
}));

vi.mock('~/lib/query/tenant-members', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useTenantChangeRolesMutation: (actorUserId: string | null) => {
		mocks.actorUserId = actorUserId;

		return { mutateAsync: mocks.change, isPending: false };
	},
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	toastLocalMutationResult: { error: mocks.toastError },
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
	'common:owner-chip-label': 'Propriétaire',
	'member-roles-gone': 'A role is gone.',
	'member-roles-forbidden': 'Not allowed.',
	'member-roles-limit-unknown': 'Too many roles.',
	'member-change-roles': 'Change roles',
	'member-roles-required': 'At least one role is required.',
	'common:save': 'Save',
	'common:cancel': 'Cancel',
	'common:leave-page': 'Leave page',
	'common:unsaved-changes-dialog-title': 'Leave without saving?',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: { max?: string }) =>
			`${LABELS[key] ?? key}${options?.max === undefined ? '' : ` ${options.max}`}`,
	}),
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
	roleItems: [
		{ id: 'role-1', name: 'Editors', isDefault: false, isFullAccess: false },
	],
	status: 'Active',
	avatarUrl: null,
	displayName: 'Ada Lovelace',
};

type DrawerProps = Parameters<typeof ChangeMemberRolesDrawer>[0];

const baseProps = (overrides: Partial<DrawerProps> = {}): DrawerProps => ({
	userId: MEMBER.id,
	member: MEMBER,
	isRosterReady: true,
	onUnavailable: vi.fn<() => void>(),
	tenantId: 't1',
	tenantName: 'Acme',
	actorUserId: 'actor-1',
	isActorFullAccess: true,
	onOpenChange: vi.fn<(isOpen: boolean) => void>(),
	...overrides,
});

const renderDrawer = (overrides: Partial<DrawerProps> = {}) => {
	const props = baseProps(overrides);
	const view = render(<ChangeMemberRolesDrawer {...props} />);

	return {
		onOpenChange: props.onOpenChange,
		onUnavailable: props.onUnavailable,
		update: (next: Partial<DrawerProps>) =>
			view.rerender(<ChangeMemberRolesDrawer {...props} {...next} />),
	};
};

const refusal = (
	status: number,
	translationKey: string,
	errors?: Record<string, string[]>,
) => ({ status, translationKey, detail: 'x', errors });

const OWNER_MEMBER: StaffTenantUserRow = {
	...MEMBER,
	roleItems: [
		{ id: 'role-o', name: 'Owner', isDefault: false, isFullAccess: true },
		{ id: 'role-x', name: 'Owner', isDefault: false, isFullAccess: false },
	],
};

afterEach(() => {
	cleanup();
	mocks.change.mockReset();
	mocks.toastError.mockReset();
});

describe('ChangeMemberRolesDrawer', () => {
	test("starts from the member's current roles", () => {
		renderDrawer();

		expect(screen.getByTestId('chips').textContent).toBe('Editors');
	});

	test("names the seeded Owner role in the viewer's language, never a customer role", () => {
		renderDrawer({ member: OWNER_MEMBER });

		expect(screen.getByTestId('chips').textContent).toBe('Propriétaire,Owner');
	});

	test('saves the whole new role set with the roles it started from, then closes', async () => {
		mocks.change.mockResolvedValue(undefined);
		const { onOpenChange } = renderDrawer();
		const user = userEvent.setup();

		await user.click(screen.getByRole('button', { name: 'pick' }));
		await user.click(screen.getByRole('button', { name: 'Save' }));

		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(mocks.change).toHaveBeenCalledWith({
			tenantId: 't1',
			userId: 'user-1',
			roleIds: ['role-2'],
			expectedRoleIds: ['role-1'],
		});
	});

	test('refuses an empty selection without calling the API', async () => {
		const { onOpenChange } = renderDrawer();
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
		const { onOpenChange } = renderDrawer();
		const user = userEvent.setup();

		await user.click(screen.getByRole('button', { name: 'Save' }));

		await waitFor(() => expect(mocks.change).toHaveBeenCalled());
		expect(onOpenChange).not.toHaveBeenCalled();
		expect(mocks.toastError).not.toHaveBeenCalled();
	});

	test.each([
		[refusal(422, 'not-found', { 'r-1': ['bad'] }), 'A role is gone.'],
		[refusal(403, 'forbidden'), 'Not allowed.'],
		[
			refusal(422, 'max-roles-per-user-exceeded', {
				roleIds: ['Cannot assign more than 5 roles'],
			}),
			'member-roles-limit 5',
		],
	])('tells a refusal its true cause (%#)', async (error, expected) => {
		mocks.change.mockRejectedValue(error);
		renderDrawer();
		const user = userEvent.setup();

		await user.click(screen.getByRole('button', { name: 'Save' }));

		await waitFor(() => expect(mocks.toastError).toHaveBeenCalled());
		expect(mocks.toastError).toHaveBeenCalledWith(expected);
	});

	test('roles changed meanwhile: nothing is overwritten and the fresh roles replace the form', async () => {
		mocks.change.mockRejectedValue(refusal(409, 'member-roles-changed'));
		const { update } = renderDrawer();
		const user = userEvent.setup();
		await user.click(screen.getByRole('button', { name: 'pick' }));

		await user.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(mocks.change).toHaveBeenCalled());
		// The shared handler toasts this key; the roster refetch then brings the fresh row.
		update({
			member: {
				...MEMBER,
				roleItems: [
					{
						id: 'role-3',
						name: 'Analysts',
						isDefault: false,
						isFullAccess: false,
					},
				],
			},
		});

		await waitFor(() =>
			expect(screen.getByTestId('chips').textContent).toBe('Analysts'),
		);
		mocks.change.mockResolvedValue(undefined);
		await user.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() =>
			expect(mocks.change).toHaveBeenLastCalledWith(
				expect.objectContaining({ expectedRoleIds: ['role-3'] }),
			),
		);
		expect(mocks.toastError).not.toHaveBeenCalled();
	});

	test('cancel closes at once when nothing changed, and asks first when dirty', async () => {
		const { onOpenChange } = renderDrawer();
		const user = userEvent.setup();

		await user.click(screen.getByRole('button', { name: 'pick' }));
		await user.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(onOpenChange).not.toHaveBeenCalled();
		await user.click(await screen.findByRole('button', { name: 'Leave page' }));
		expect(onOpenChange).toHaveBeenCalledWith(false);

		cleanup();
		const clean = renderDrawer();
		await user.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(clean.onOpenChange).toHaveBeenCalledWith(false);
	});

	test('a non-Owner gets the Owner role locked, the own row included', () => {
		renderDrawer({ isActorFullAccess: false });
		expect(mocks.fieldActorFullAccess).toBe(false);
		cleanup();

		renderDrawer({ isActorFullAccess: true });
		expect(mocks.fieldActorFullAccess).toBe(true);
	});

	test('tells the mutation who the actor is', () => {
		renderDrawer();

		expect(mocks.actorUserId).toBe('actor-1');
	});

	test('a refetch that moves the member off the page keeps the open drawer and its draft', async () => {
		const { update } = renderDrawer();
		const user = userEvent.setup();
		await user.click(screen.getByRole('button', { name: 'pick' }));

		update({ member: null });

		expect(screen.getByTestId('change-member-roles-drawer')).toBeTruthy();
		expect(screen.getByTestId('chips').textContent).toBe('Reviewers');
	});

	test('a member that is not on the loaded page is reported once, and nothing opens', () => {
		const { update, onUnavailable } = renderDrawer({
			member: null,
			isRosterReady: false,
		});
		expect(onUnavailable).not.toHaveBeenCalled();

		update({ member: null, isRosterReady: true });
		update({ member: null, isRosterReady: true });

		expect(onUnavailable).toHaveBeenCalledTimes(1);
		expect(screen.queryByTestId('change-member-roles-drawer')).toBeNull();
	});

	test('a member who appears once the roster has loaded opens the drawer', () => {
		const { update, onUnavailable } = renderDrawer({
			member: null,
			isRosterReady: false,
		});

		update({ member: MEMBER, isRosterReady: true });

		expect(screen.getByTestId('chips').textContent).toBe('Editors');
		expect(onUnavailable).not.toHaveBeenCalled();
	});
});
