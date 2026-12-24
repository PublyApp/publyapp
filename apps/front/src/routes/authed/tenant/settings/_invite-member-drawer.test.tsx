/**
 * @vitest-environment jsdom
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { RolePickerOption } from '~/components/roles/role-picker-options';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

type InviteInput = { tenantId: string; email: string; roleIds: string[] };
type InviteResult = { invitationId: string } | undefined;

const mocks = vi.hoisted(() => ({
	invite: vi.fn<(input: InviteInput) => Promise<InviteResult>>(),
	toast: vi.fn<(error: unknown, fallback?: string) => Promise<void>>(),
	toastError: vi.fn<(message: string) => void>(),
	canViewRoles: true,
	canFreeAPlace: true,
}));

vi.mock('@tanstack/react-router', () => ({
	useBlocker: () => ({ status: 'idle' }),
}));

vi.mock('~/lib/query/tenant-members', async (importOriginal) => ({
	...(await importOriginal<object>()),
	useTenantInviteMutation: () => ({
		mutateAsync: mocks.invite,
		isPending: false,
	}),
}));

vi.mock('~/lib/permissions/use-permissions', () => ({
	usePermissions: () => ({
		status: 'ready',
		can: (key: string) =>
			key === 'tenant.members.remove' || key === 'tenant.invitations.revoke'
				? mocks.canFreeAPlace
				: mocks.canViewRoles,
		hasFullAccess: false,
	}),
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: mocks.toast,
	toastLocalMutationResult: { error: mocks.toastError },
}));

vi.mock('~/lib/i18n/use-field-error-translator', () => ({
	useFieldErrorTranslator: () => (error: { code: string }) =>
		`field:${error.code}`,
}));

vi.mock('~/lib/i18n/use-response-message-translator', () => ({
	useResponseMessageTranslator: () => () => undefined,
}));

const EDITORS: RolePickerOption = {
	id: 'role-1',
	label: 'Editors',
	description: null,
};

// The picker is pinned in its own suite: here a button stands in for it.
vi.mock('./_invite-roles-field', async () => {
	const { useFormContext } = await import('react-hook-form');

	return {
		InviteRolesField: ({ label }: { label: string }) => {
			const { setValue } = useFormContext();

			return (
				<button type="button" onClick={() => setValue('roles', [EDITORS])}>
					{label}
				</button>
			);
		},
	};
});

const LABELS: TestLabelMap = {
	'common:invite-member': 'Invite member',
	'invite-email-label': 'Email address',
	'unsaved-changes-dialog-title': 'Leave without saving?',
	'unsaved-changes-dialog-description': 'Changes will be lost.',
	'leave-page': 'Leave page',
	leave: 'Leave',
	'common:email-required': 'Email is required.',
	'common:enter-valid-email-address': 'Enter a valid email address.',
	'common:roles': 'Roles',
	'common:cancel': 'Cancel',
	'common:send-invitation': 'Send invitation',
	'common:invite-tenant-user-failed': 'Unable to send the invitation.',
	'invite-member-description': 'Send an invitation by email.',
	'invite-email-hint': 'Join {{name}}. Valid for 7 days.',
	'invite-roles-no-access': 'You cannot view roles here.',
	'invite-staff-account-refusal': 'This address cannot be invited here.',
	'invite-seat-limit-next': 'Free a place first.',
	'invite-seat-limit-contact': 'Contact an administrator.',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, params?: { name?: string }) =>
			(LABELS[key] ?? key).replace('{{name}}', params?.name ?? ''),
	}),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { InviteMemberDrawer } from './_invite-member-drawer';

const renderDrawer = () => {
	const onOpenChange = vi.fn<(isOpen: boolean) => void>();
	const view = render(
		<InviteMemberDrawer
			tenantId="t1"
			tenantName="Acme"
			isOpen
			onOpenChange={onOpenChange}
		/>,
	);
	const setOpen = (isOpen: boolean) =>
		view.rerender(
			<InviteMemberDrawer
				tenantId="t1"
				tenantName="Acme"
				isOpen={isOpen}
				onOpenChange={onOpenChange}
			/>,
		);

	return Object.assign(onOpenChange, { setOpen });
};

const send = async (email: string, withRole = false) => {
	const user = userEvent.setup();
	await user.type(screen.getByLabelText('Email address'), email);
	if (withRole) {
		await user.click(screen.getByRole('button', { name: 'Roles' }));
	}
	await user.click(screen.getByRole('button', { name: 'Send invitation' }));
};

afterEach(() => {
	cleanup();
	mocks.invite.mockReset();
	mocks.toast.mockReset();
	mocks.toastError.mockReset();
	mocks.canViewRoles = true;
	mocks.canFreeAPlace = true;
});

describe('InviteMemberDrawer', () => {
	test('shows the 7-day hint with the organisation name', () => {
		renderDrawer();

		expect(screen.getByText('Join Acme. Valid for 7 days.')).toBeTruthy();
	});

	test('sends the trimmed address and the picked role ids, then closes', async () => {
		mocks.invite.mockResolvedValue({ invitationId: 'i1' });
		const onOpenChange = renderDrawer();

		await send('  pierre@acme.example ', true);

		await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		expect(mocks.invite).toHaveBeenCalledWith({
			tenantId: 't1',
			email: 'pierre@acme.example',
			roleIds: ['role-1'],
		});
	});

	test('refuses a missing or malformed address without calling the API', async () => {
		renderDrawer();
		await userEvent
			.setup()
			.click(screen.getByRole('button', { name: 'Send invitation' }));
		await waitFor(() =>
			expect(screen.getByText('Email is required.')).toBeTruthy(),
		);

		await send('nope');

		await waitFor(() =>
			expect(screen.getByText('Enter a valid email address.')).toBeTruthy(),
		);
		expect(mocks.invite).not.toHaveBeenCalled();
	});

	test.each([
		[
			'user-already-member-of-tenant',
			'User is already a member of this organization',
		],
		[
			'pending-invitation-exists',
			'A pending invitation already exists for this email',
		],
		['user-has-staff-account', 'This address cannot be invited here.'],
	])(
		'a 409 « %s » is answered on the e-mail field with the API cause',
		async (translationKey, detail) => {
			mocks.invite.mockRejectedValue({ status: 409, translationKey, detail });
			const onOpenChange = renderDrawer();

			await send('pierre@acme.example');

			await waitFor(() => expect(screen.getByText(detail)).toBeTruthy());
			expect(onOpenChange).not.toHaveBeenCalledWith(false);
			expect(mocks.toast).not.toHaveBeenCalled();
		},
	);

	test.each([
		[true, 'Free a place first.'],
		[false, 'Contact an administrator.'],
	])(
		'no place left: someone who can free one (%s) reads: %s',
		async (canFreeAPlace, advice) => {
			mocks.canFreeAPlace = canFreeAPlace;
			mocks.invite.mockRejectedValue({
				status: 422,
				translationKey: 'tenant-seat-limit-reached',
				detail: 'Limit of 5 people reached',
			});
			renderDrawer();

			await send('pierre@acme.example');

			await waitFor(() =>
				expect(
					screen.getByText(`Limit of 5 people reached. ${advice}`),
				).toBeTruthy(),
			);
		},
	);

	test('a 422 about the e-mail goes on the e-mail field', async () => {
		mocks.invite.mockRejectedValue({
			status: 422,
			errors: { email: ['Email is not valid'] },
		});
		renderDrawer();

		await send('pierre@acme.example');

		await waitFor(() =>
			expect(screen.getByText('Email is not valid')).toBeTruthy(),
		);
		expect(mocks.toast).not.toHaveBeenCalled();
	});

	test('a 422 about something else is a toast, the drawer stays open', async () => {
		const failure = { status: 422, errors: { roleIds: ['Unknown role'] } };
		mocks.invite.mockRejectedValue(failure);
		const onOpenChange = renderDrawer();

		await send('pierre@acme.example', true);

		await waitFor(() =>
			expect(mocks.toast).toHaveBeenCalledWith(
				failure,
				'Unable to send the invitation.',
			),
		);
		expect(onOpenChange).not.toHaveBeenCalledWith(false);
	});

	test.each([403, 429])(
		'a %i is toasted by the mutation, not repeated on a field',
		async (status) => {
			mocks.invite.mockRejectedValue({ status, detail: 'Refused for now' });
			const onOpenChange = renderDrawer();

			await send('pierre@acme.example');

			await waitFor(() => expect(mocks.invite).toHaveBeenCalled());
			expect(screen.queryByText('Refused for now')).toBeNull();
			expect(mocks.toast).not.toHaveBeenCalled();
			expect(onOpenChange).not.toHaveBeenCalledWith(false);
		},
	);

	test('without roles.view the roles field is replaced by a plain explanation', () => {
		mocks.canViewRoles = false;
		renderDrawer();

		expect(screen.getByTestId('invite-roles-no-access').textContent).toBe(
			'You cannot view roles here.',
		);
		expect(screen.queryByRole('button', { name: 'Roles' })).toBeNull();
	});

	test('cancel closes without sending', async () => {
		const onOpenChange = renderDrawer();

		await userEvent
			.setup()
			.click(screen.getByRole('button', { name: 'Cancel' }));

		expect(onOpenChange).toHaveBeenCalledWith(false);
		expect(mocks.invite).not.toHaveBeenCalled();
	});

	describe('unsaved changes', () => {
		const typeSomething = async () =>
			userEvent.setup().type(screen.getByLabelText('Email address'), 'pi');

		test('Cancel on a clean form closes at once', async () => {
			const onOpenChange = renderDrawer();

			await userEvent
				.setup()
				.click(screen.getByRole('button', { name: 'Cancel' }));

			expect(onOpenChange).toHaveBeenCalledWith(false);
		});

		test.each([
			[
				'Cancel',
				async () =>
					userEvent
						.setup()
						.click(screen.getByRole('button', { name: 'Cancel' })),
			],
			['Escape', async () => userEvent.setup().keyboard('{Escape}')],
		])(
			'%s on a dirty form asks first, and leaving then closes',
			async (_name, leave) => {
				const onOpenChange = renderDrawer();
				await typeSomething();

				await leave();

				await waitFor(() =>
					expect(screen.getByText('Leave without saving?')).toBeTruthy(),
				);
				expect(onOpenChange).not.toHaveBeenCalled();
				await userEvent
					.setup()
					.click(screen.getByRole('button', { name: 'Leave' }));
				expect(onOpenChange).toHaveBeenCalledWith(false);
			},
		);

		test('a sent invitation closes without asking', async () => {
			mocks.invite.mockResolvedValue({ invitationId: 'i1' });
			const onOpenChange = renderDrawer();

			await send('pierre@acme.example');

			await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
			expect(screen.queryByText('Leave without saving?')).toBeNull();
		});
	});

	describe('closing and reopening', () => {
		test('a drawer left dirty by the URL (Back, Leave) opens empty again', async () => {
			const drawer = renderDrawer();
			await userEvent
				.setup()
				.type(screen.getByLabelText('Email address'), 'pi');

			drawer.setOpen(false);
			drawer.setOpen(true);

			expect(
				(screen.getByLabelText('Email address') as HTMLInputElement).value,
			).toBe('');
		});

		test('nothing closes the drawer while the invitation is on its way', async () => {
			let finish: (value: InviteResult) => void = () => undefined;
			mocks.invite.mockReturnValue(
				new Promise<InviteResult>((resolve) => {
					finish = resolve;
				}),
			);
			const onOpenChange = renderDrawer();
			await send('pierre@acme.example');

			await userEvent.setup().keyboard('{Escape}');

			expect(onOpenChange).not.toHaveBeenCalled();
			expect(screen.queryByText('Leave without saving?')).toBeNull();
			finish({ invitationId: 'i1' });
			await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
		});

		test('a refusal that arrives after Back and « Leave page » is shown as a toast', async () => {
			let refuse: (error: unknown) => void = () => undefined;
			mocks.invite.mockReturnValue(
				new Promise<InviteResult>((_resolve, reject) => {
					refuse = reject;
				}),
			);
			const drawer = renderDrawer();
			await send('pierre@acme.example');

			drawer.setOpen(false);
			refuse({
				status: 409,
				translationKey: 'pending-invitation-exists',
				detail: 'A pending invitation already exists',
			});

			await waitFor(() => expect(mocks.toastError).toHaveBeenCalled());
		});

		test('a late success never closes a drawer opened again meanwhile', async () => {
			let finish: (value: InviteResult) => void = () => undefined;
			mocks.invite.mockReturnValue(
				new Promise<InviteResult>((resolve) => {
					finish = resolve;
				}),
			);
			const drawer = renderDrawer();
			await send('pierre@acme.example');

			drawer.setOpen(false);
			drawer.setOpen(true);
			finish({ invitationId: 'i1' });
			await Promise.resolve();
			await Promise.resolve();

			expect(drawer).not.toHaveBeenCalledWith(false);
		});
	});
});
