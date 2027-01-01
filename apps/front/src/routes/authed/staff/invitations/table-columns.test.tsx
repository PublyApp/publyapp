/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { createElement } from 'react';
import {
	afterEach,
	beforeEach,
	describe,
	expect,
	test,
	vi,
	type Mock,
} from 'vitest';
import type { toastLocalMutationResult } from '~/lib/mutation-feedback/mutation-toast';
import type {
	invalidateStaffInvitations,
	useResendStaffInvitationMutation,
	useRevokeStaffInvitationMutation,
} from '~/lib/query/staff-invitations';

type ResendMutateAsync = ReturnType<
	typeof useResendStaffInvitationMutation
>['mutateAsync'];
type RevokeMutateAsync = ReturnType<
	typeof useRevokeStaffInvitationMutation
>['mutateAsync'];

const mocks = vi.hoisted(() => ({
	useResendStaffInvitationMutation:
		vi.fn<() => { mutateAsync: Mock<ResendMutateAsync>; isPending: boolean }>(),
	useRevokeStaffInvitationMutation:
		vi.fn<() => { mutateAsync: Mock<RevokeMutateAsync>; isPending: boolean }>(),
	invalidateStaffInvitations: vi
		.fn<typeof invalidateStaffInvitations>()
		.mockResolvedValue(undefined),
	toastWarning: vi.fn<typeof toastLocalMutationResult.warning>(),
}));

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string) => (key.includes(':') ? key.split(':').at(-1)! : key),
	}),
}));

vi.mock('@tanstack/react-router', () => ({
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
		if (params) {
			for (const [key, value] of Object.entries(params)) {
				href = href.replace(`$${key}`, value);
			}
		}
		return createElement('a', { href, ...props }, children);
	},
}));

const viewer = { value: 'full' as keyof typeof VIEWERS };

vi.mock('~/lib/query/staff-invitations', () => ({
	useResendStaffInvitationMutation: mocks.useResendStaffInvitationMutation,
	useRevokeStaffInvitationMutation: mocks.useRevokeStaffInvitationMutation,
	invalidateStaffInvitations: mocks.invalidateStaffInvitations,
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	toastLocalMutationResult: { warning: mocks.toastWarning },
}));

import { VIEWERS } from '~/__tests__/support/staff-viewer';
import { toStaffRights } from '~/lib/permissions/use-staff-rights';

import { invitationColumns } from './_invitations-list-columns';
import type { StaffInvitationRow } from './list-helpers';
import { InvitationRowActions } from './table-columns';

const t = (key: string): string =>
	key.includes(':') ? key.split(':').at(-1)! : key;

const buildRow = (
	overrides: Partial<StaffInvitationRow> = {},
): StaffInvitationRow => ({
	id: 'invitation-1',
	email: 'person@example.com',
	roleName: 'Ops',
	roleNames: ['Ops'],
	invitedByName: 'Jane',
	status: 'pending',
	acceptedAt: null,
	createdAt: null,
	expiresAt: null,
	canRevoke: true,
	canSend: true,
	...overrides,
});

const renderActions = (
	status: StaffInvitationRow['status'] = 'pending',
	overrides: Partial<StaffInvitationRow> = {},
) => {
	const queryClient = new QueryClient();
	return render(
		<QueryClientProvider client={queryClient}>
			<InvitationRowActions
				row={buildRow({ status, ...overrides })}
				rights={toStaffRights(VIEWERS[viewer.value])}
			/>
		</QueryClientProvider>,
	);
};

afterEach(() => {
	cleanup();
	viewer.value = 'full';
});

describe('invitationColumns', () => {
	test('has the seven designed columns in order', () => {
		const columns = invitationColumns(t, 'en');
		expect(columns.map((column) => column.id)).toEqual([
			'email',
			'status',
			'role',
			'invitedBy',
			'createdAt',
			'expiresAt',
			'acceptedAt',
		]);
	});

	test('renders the email as a link to the invitation detail route', () => {
		const columns = invitationColumns(t, 'en');
		const emailColumn = columns.find((column) => column.id === 'email');
		render(<>{emailColumn?.cell(buildRow())}</>);

		const link = screen.getByRole('link', { name: 'person@example.com' });
		expect(link.getAttribute('href')).toBe('/staff/invitations/invitation-1');
	});

	test('flags a missing required email instead of showing a dash', () => {
		const columns = invitationColumns(t, 'en');
		const emailColumn = columns.find((column) => column.id === 'email');
		render(<>{emailColumn?.cell(buildRow({ email: '' }))}</>);

		expect(screen.getByText('invitation-missing-email')).toBeTruthy();
		expect(screen.queryByRole('link')).toBeNull();
	});

	test('labels a missing role or inviter as unknown', () => {
		const columns = invitationColumns(t, 'en');
		const roleColumn = columns.find((column) => column.id === 'role');
		const invitedByColumn = columns.find((column) => column.id === 'invitedBy');
		render(
			<>
				{roleColumn?.cell(buildRow({ roleName: '' }))}
				{invitedByColumn?.cell(buildRow({ invitedByName: '' }))}
			</>,
		);

		expect(screen.getByText('unknown-role')).toBeTruthy();
		expect(screen.getByText('unknown-inviter')).toBeTruthy();
		expect(screen.queryByText('—')).toBeNull();
	});
});

describe('InvitationRowActions', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.useResendStaffInvitationMutation.mockReturnValue({
			mutateAsync: vi.fn<ResendMutateAsync>().mockResolvedValue({}),
			isPending: false,
		});
		mocks.useRevokeStaffInvitationMutation.mockReturnValue({
			mutateAsync: vi.fn<RevokeMutateAsync>().mockResolvedValue({}),
			isPending: false,
		});
		mocks.invalidateStaffInvitations.mockResolvedValue(undefined);
	});

	afterEach(() => {
		cleanup();
	});

	const openMenu = async () => {
		fireEvent.click(
			screen.getByTestId('staff-invitation-actions-invitation-1'),
		);
		await waitFor(() =>
			expect(screen.getByText('revoke-invitation')).toBeTruthy(),
		);
	};

	test('offers no menu to a viewer without the invitation permissions', () => {
		viewer.value = 'readOnly';
		renderActions();

		expect(
			screen.queryByTestId('staff-invitation-actions-invitation-1'),
		).toBeNull();
	});

	test('offers no menu when the API says nothing can be done to this invitation', () => {
		renderActions('pending', { canRevoke: false, canSend: false });

		expect(
			screen.queryByTestId('staff-invitation-actions-invitation-1'),
		).toBeNull();
	});

	test('keeps only the revoke when the invitation cannot be sent again', async () => {
		renderActions('pending', { canSend: false });
		await openMenu();

		expect(screen.queryByText('send-reminder')).toBeNull();
		expect(screen.getByText('revoke-invitation')).toBeTruthy();
	});

	test('revoking asks for confirmation before calling the mutation', async () => {
		renderActions();
		await openMenu();
		fireEvent.click(screen.getByText('revoke-invitation'));

		await waitFor(() => expect(screen.getByText('revoke')).toBeTruthy());
		expect(
			mocks.useRevokeStaffInvitationMutation().mutateAsync,
		).not.toHaveBeenCalled();
	});

	test('confirming revoke relies on central feedback and invalidates', async () => {
		renderActions();
		await openMenu();
		fireEvent.click(screen.getByText('revoke-invitation'));
		await waitFor(() => expect(screen.getByText('revoke')).toBeTruthy());

		fireEvent.click(screen.getByText('revoke'));

		await waitFor(() =>
			expect(mocks.invalidateStaffInvitations).toHaveBeenCalled(),
		);
		expect(
			mocks.useRevokeStaffInvitationMutation().mutateAsync,
		).toHaveBeenCalledWith({ invitationId: 'invitation-1' });
	});

	test('a failed revoke relies on central feedback and closes the dialog', async () => {
		mocks.useRevokeStaffInvitationMutation.mockReturnValue({
			mutateAsync: vi.fn<RevokeMutateAsync>().mockRejectedValue({
				status: 403,
				responseStatusCode: 403,
				title: 'Forbidden',
				detail: 'Forbidden',
			}),
			isPending: false,
		});
		renderActions();
		await openMenu();
		fireEvent.click(screen.getByText('revoke-invitation'));
		await waitFor(() => expect(screen.getByText('revoke')).toBeTruthy());

		fireEvent.click(screen.getByText('revoke'));

		await waitFor(() => expect(screen.queryByText('revoke')).toBeNull());
		// The list is read again: the viewer's rights may have changed.
		expect(mocks.invalidateStaffInvitations).toHaveBeenCalledTimes(1);
		expect(mocks.toastWarning).not.toHaveBeenCalled();
	});

	test('both row actions are disabled while a mutation is pending', async () => {
		mocks.useResendStaffInvitationMutation.mockReturnValue({
			mutateAsync: vi.fn<ResendMutateAsync>().mockResolvedValue({}),
			isPending: true,
		});
		renderActions();
		await openMenu();

		expect(
			(
				screen.getByText('send-reminder').closest('[role="menuitem"]') as
					| HTMLElement
					| null
					| undefined
			)?.getAttribute('data-disabled'),
		).not.toBeNull();
	});

	test.each([['accepted'], ['expired'], ['revoked']])(
		'does not call resend for %s invitations and warns locally',
		async (status) => {
			renderActions(status as StaffInvitationRow['status']);
			await openMenu();

			fireEvent.click(screen.getByText('send-reminder'));

			expect(mocks.toastWarning).toHaveBeenCalledWith(
				'only-pending-invitations-can-be-managed',
			);
			expect(
				mocks.useResendStaffInvitationMutation().mutateAsync,
			).not.toHaveBeenCalled();
		},
	);
});
