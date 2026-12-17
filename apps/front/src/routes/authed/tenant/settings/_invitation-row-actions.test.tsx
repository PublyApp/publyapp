/**
 * @vitest-environment jsdom
 */
import {
	MutationCache,
	QueryClient,
	QueryClientProvider,
} from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { TENANT_PERMISSION } from '~/lib/permissions/effective-permissions';
import type { StaffTenantInvitationRow } from '~/lib/query/staff-tenant-invitations';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

import type { MutationFeedbackIntent } from '@org/shared-ts/lib/mutation-feedback/types';

const mocks = vi.hoisted(() => ({
	remove: vi.fn<() => Promise<object | undefined>>(),
	resend: vi.fn<() => Promise<object | undefined>>(),
	byInvitationId: vi.fn<(id: string) => object>(),
	display: vi.fn<(intent: MutationFeedbackIntent) => Promise<void>>(() =>
		Promise.resolve(),
	),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateClient: () => ({
			invitations: { byInvitationId: mocks.byInvitationId },
		}),
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));
vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayMutationFeedback: mocks.display,
}));
vi.mock('~/lib/session/session-invalidation-channel', () => ({
	triggerSessionInvalidated: vi.fn<() => void>(),
}));

const LABELS: TestLabelMap = {
	'common:resend': 'Resend',
	'invitation-cancel': 'Cancel invitation',
	'invitation-cancel-title': 'Cancel the invitation?',
	'invitation-owner-action-reason': 'Only an Owner can do this',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => LABELS[key] ?? key }),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { handleMutationError, handleMutationSuccess } from '~/router';

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import {
	InvitationRowActions,
	type InvitationActor,
} from './_invitation-row-actions';

const ALL = new Set<string>([
	TENANT_PERMISSION.invitationsResend,
	TENANT_PERMISSION.invitationsRevoke,
]);
const actorOf = (granted = ALL, hasFullAccess = false): InvitationActor => ({
	hasFullAccess,
	can: (...keys) => keys.every((key) => granted.has(key)),
});

const invitationOf = (isFullAccess = false): StaffTenantInvitationRow => ({
	id: 'inv-1',
	email: 'pierre@acme.example',
	status: 'Pending',
	scope: 'Tenant',
	roleName: null,
	roles: [{ id: 'r1', name: 'Editors', isFullAccess }],
	roleNames: ['Editors'],
	invitedByName: 'Admin',
	acceptedAt: null,
	createdAt: null,
	expiresAt: null,
});

const renderRow = (invitation = invitationOf(), actor = actorOf()) => {
	const queryClient = new QueryClient({
		mutationCache: new MutationCache({
			onError: (error, _v, _c, mutation) =>
				handleMutationError(error, mutation),
			onSuccess: (data, _v, _c, mutation) =>
				handleMutationSuccess(data, mutation),
		}),
	});
	const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
	render(
		<QueryClientProvider client={queryClient}>
			<InvitationRowActions
				tenantId="tenant-1"
				invitation={invitation}
				actor={actor}
			/>
		</QueryClientProvider>,
	);

	return { invalidate };
};

const openMenu = () =>
	fireEvent.click(screen.getByRole('button', { name: 'common:actions-for' }));

beforeEach(() => {
	mocks.byInvitationId.mockReturnValue({
		delete: mocks.remove,
		resend: { post: mocks.resend },
	});
	mocks.remove.mockResolvedValue({});
	mocks.resend.mockResolvedValue({});
});

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe('InvitationRowActions', () => {
	test('resend calls its endpoint at once, refreshes the list and toasts', async () => {
		const { invalidate } = renderRow();
		openMenu();
		fireEvent.click(
			await screen.findByTestId('tenant-invitation-action-resend'),
		);

		await vi.waitFor(() => expect(mocks.resend).toHaveBeenCalledTimes(1));
		expect(mocks.byInvitationId).toHaveBeenCalledWith('inv-1');
		await vi.waitFor(() =>
			expect(invalidate).toHaveBeenCalledWith({
				queryKey: ['tenant', 'tenant-members', 'invitations'],
			}),
		);
		expect(mocks.display).toHaveBeenCalledWith(
			expect.objectContaining({ kind: 'success' }),
		);
	});

	test('cancel asks first, then deletes the invitation', async () => {
		renderRow();
		openMenu();
		fireEvent.click(
			await screen.findByTestId('tenant-invitation-action-cancel'),
		);

		expect(mocks.remove).not.toHaveBeenCalled();
		fireEvent.click(
			await screen.findByRole('button', { name: 'Cancel invitation' }),
		);
		await vi.waitFor(() => expect(mocks.remove).toHaveBeenCalledTimes(1));
	});

	test('a refusal is shown with its cause and the list is refreshed', async () => {
		mocks.remove.mockRejectedValue({
			responseStatusCode: 409,
			translationKey: 'invitation-token-already-accepted',
			title: 'This invitation has already been accepted',
		});
		const { invalidate } = renderRow();
		openMenu();
		fireEvent.click(
			await screen.findByTestId('tenant-invitation-action-cancel'),
		);
		fireEvent.click(
			await screen.findByRole('button', { name: 'Cancel invitation' }),
		);

		await vi.waitFor(() => expect(mocks.display).toHaveBeenCalledTimes(1));
		expect(mocks.display).toHaveBeenCalledWith(
			expect.objectContaining({
				kind: 'error',
				translationKey: 'invitation-token-already-accepted',
			}),
		);
		await vi.waitFor(() => expect(invalidate).toHaveBeenCalled());
	});

	test('each entry needs its own permission, none means no menu', () => {
		renderRow(
			invitationOf(),
			actorOf(new Set([TENANT_PERMISSION.invitationsResend])),
		);
		openMenu();

		expect(screen.queryByTestId('tenant-invitation-action-cancel')).toBeNull();
		cleanup();

		renderRow(invitationOf(), actorOf(new Set()));
		expect(screen.queryByRole('button')).toBeNull();
	});

	test('an invitation granting Owner is disabled with its reason for a non-Owner', async () => {
		renderRow(invitationOf(true), actorOf(ALL, false));
		openMenu();

		const resend = await screen.findByTestId('tenant-invitation-action-resend');
		const cancel = screen.getByTestId('tenant-invitation-action-cancel');
		expect(resend.getAttribute('aria-disabled')).toBe('true');
		expect(cancel.getAttribute('aria-disabled')).toBe('true');
		expect(screen.getAllByText('Only an Owner can do this')).toHaveLength(2);
		fireEvent.click(resend);
		expect(mocks.resend).not.toHaveBeenCalled();
	});

	test('an Owner may act on an invitation granting Owner', async () => {
		renderRow(invitationOf(true), actorOf(ALL, true));
		openMenu();

		const resend = await screen.findByTestId('tenant-invitation-action-resend');
		expect(resend.getAttribute('aria-disabled')).not.toBe('true');
		expect(screen.queryByText('Only an Owner can do this')).toBeNull();
	});
});
