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
	actorUserId: undefined as string | null | undefined,
	isPending: false,
	toastError: vi.fn<(message: string) => void>(),
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	toastLocalMutationResult: { error: mocks.toastError },
}));

vi.mock('~/lib/query/tenant-members', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useTenantChangeRolesMutation: (actorUserId: string | null) => {
		mocks.actorUserId = actorUserId;

		return { mutateAsync: mocks.change, isPending: mocks.isPending };
	},
}));

vi.mock('@tanstack/react-router', () => ({
	useBlocker: () => ({ status: 'idle' }),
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
		MemberRolesField: ({ hint }: { hint?: string }) => {
			const { setValue, control, formState } = useFormContext();
			const roles = useWatch({ control, name: 'roles' }) as RolePickerOption[];

			return (
				<div>
					<p>{hint}</p>
					<p role="alert">{formState.errors.roles?.message as string}</p>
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
	'member-change-roles': 'Change roles',
	'member-roles-required': 'At least one role is required.',
	'common:save': 'Save',
	'common:cancel': 'Cancel',
	leave: 'Leave',
	'common:unsaved-changes-dialog-title': 'Leave without saving?',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: { max?: string }) =>
			`${LABELS[key] ?? key}${options?.max === undefined ? '' : ` ${options.max}`}`,
		// The refusals are worded for an English UI: the API detail stays.
		i18n: { language: 'en', resolvedLanguage: 'en' },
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
	canBeChanged: true,
	canBeEdited: true,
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
	roster: 'ready',
	onUnavailable: vi.fn<() => void>(),
	tenantId: 't1',
	tenantName: 'Acme',
	actorUserId: 'actor-1',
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

const OUTDATED = { status: 409, translationKey: 'member-roles-changed' };

const OWNER_MEMBER: StaffTenantUserRow = {
	...MEMBER,
	roleItems: [
		{ id: 'role-o', name: 'Owner', isDefault: false, isFullAccess: true },
		{ id: 'role-x', name: 'Owner', isDefault: false, isFullAccess: false },
	],
};

afterEach(() => {
	cleanup();
	mocks.isPending = false;
	mocks.change.mockReset();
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

		await user.click(screen.getByRole('button', { name: 'pick' }));
		await user.click(screen.getByRole('button', { name: 'Save' }));

		await waitFor(() => expect(mocks.change).toHaveBeenCalled());
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	test('a role the member may no longer give is told on the roles field and the picks stay', async () => {
		mocks.change.mockRejectedValue({
			status: 403,
			translationKey: 'cannot-give-role-with-unheld-permissions',
			detail: 'You cannot give a role that has permissions you do not have',
		});
		const { onOpenChange } = renderDrawer();
		const user = userEvent.setup();
		await user.click(screen.getByRole('button', { name: 'pick' }));

		await user.click(screen.getByRole('button', { name: 'Save' }));

		await waitFor(() =>
			expect(screen.getByRole('alert').textContent).toContain(
				'permissions you do not have',
			),
		);
		expect(screen.getByTestId('chips').textContent).toBe('Reviewers');
		expect(onOpenChange).not.toHaveBeenCalled();
	});

	test('a refusal that comes after the page was left is toasted, not lost', async () => {
		let refuse: (reason: unknown) => void = () => undefined;
		mocks.change.mockReturnValue(
			new Promise<void>((_resolve, reject) => {
				refuse = reject;
			}),
		);
		const { update } = renderDrawer();
		const user = userEvent.setup();
		await user.click(screen.getByRole('button', { name: 'pick' }));
		await user.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(mocks.change).toHaveBeenCalled());
		update({ userId: undefined });
		refuse({
			status: 403,
			translationKey: 'cannot-give-role-with-unheld-permissions',
			detail: 'You cannot give a role that has permissions you do not have',
		});

		await waitFor(() =>
			expect(mocks.toastError).toHaveBeenCalledWith(
				expect.stringContaining('permissions you do not have'),
			),
		);
	});

	test('roles changed meanwhile: nothing is overwritten and the fresh roles replace the form', async () => {
		mocks.change.mockRejectedValue(OUTDATED);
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
		// The fresh form is clean: Save waits for the admin's next change.
		await user.click(screen.getByRole('button', { name: 'pick' }));
		await user.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() =>
			expect(mocks.change).toHaveBeenLastCalledWith(
				expect.objectContaining({ expectedRoleIds: ['role-3'] }),
			),
		);
	});

	test('cancel closes at once when nothing changed, and asks first when dirty', async () => {
		const { onOpenChange } = renderDrawer();
		const user = userEvent.setup();

		await user.click(screen.getByRole('button', { name: 'pick' }));
		await user.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(onOpenChange).not.toHaveBeenCalled();
		await user.click(await screen.findByRole('button', { name: 'Leave' }));
		expect(onOpenChange).toHaveBeenCalledWith(false);

		cleanup();
		const clean = renderDrawer();
		await user.click(screen.getByRole('button', { name: 'Cancel' }));
		expect(clean.onOpenChange).toHaveBeenCalledWith(false);
	});

	test('Escape asks before leaving a dirty drawer, and Stay keeps the roles', async () => {
		const { onOpenChange } = renderDrawer();
		const user = userEvent.setup();

		await user.click(screen.getByRole('button', { name: 'pick' }));
		await user.keyboard('{Escape}');

		expect(onOpenChange).not.toHaveBeenCalled();
		expect(await screen.findByRole('button', { name: 'stay' })).toBeTruthy();
		await user.click(screen.getByRole('button', { name: 'stay' }));
		expect(screen.getByTestId('chips').textContent).toBe('Reviewers');
		expect(mocks.change).not.toHaveBeenCalled();
	});

	test('nothing closes the drawer, and no second save starts, while the save is pending', async () => {
		mocks.isPending = true;
		const { onOpenChange } = renderDrawer();
		const user = userEvent.setup();

		await user.click(screen.getByRole('button', { name: 'pick' }));
		await user.keyboard('{Escape}');
		await user.click(screen.getByRole('button', { name: 'Cancel' }));

		expect(onOpenChange).not.toHaveBeenCalled();
		expect(screen.queryByRole('button', { name: 'Leave' })).toBeNull();
		expect(mocks.change).not.toHaveBeenCalled();
	});

	test('Save stays disabled until the roles change', async () => {
		renderDrawer();
		const user = userEvent.setup();
		const save = screen.getByRole('button', { name: 'Save' });

		expect((save as HTMLButtonElement).disabled).toBe(true);
		await user.click(screen.getByRole('button', { name: 'pick' }));
		expect((save as HTMLButtonElement).disabled).toBe(false);
	});

	test('a save that ends after the drawer was left never closes or navigates', async () => {
		let finishSave: () => void = () => undefined;
		mocks.change.mockReturnValue(
			new Promise<void>((resolve) => {
				finishSave = resolve;
			}),
		);
		const { onOpenChange, update } = renderDrawer();
		const user = userEvent.setup();

		await user.click(screen.getByRole('button', { name: 'pick' }));
		await user.click(screen.getByRole('button', { name: 'Save' }));
		await waitFor(() => expect(mocks.change).toHaveBeenCalled());
		// Back and « Leave page »: the URL no longer names the member.
		update({ userId: undefined });
		finishSave();
		await Promise.resolve();
		await Promise.resolve();

		expect(onOpenChange).not.toHaveBeenCalled();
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
			roster: 'loading',
		});
		expect(onUnavailable).not.toHaveBeenCalled();

		update({ member: null, roster: 'ready' });
		update({ member: null, roster: 'ready' });

		expect(onUnavailable).toHaveBeenCalledTimes(1);
		expect(screen.queryByTestId('change-member-roles-drawer')).toBeNull();
	});

	test('a member who appears once the roster has loaded opens the drawer', () => {
		const { update, onUnavailable } = renderDrawer({
			member: null,
			roster: 'loading',
		});

		update({ member: MEMBER, roster: 'ready' });

		expect(screen.getByTestId('chips').textContent).toBe('Editors');
		expect(onUnavailable).not.toHaveBeenCalled();
	});
});
