/**
 * @vitest-environment jsdom
 */
import {
	MutationCache,
	QueryClient,
	QueryClientProvider,
} from '@tanstack/react-query';
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from '@testing-library/react';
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
	'settings:invitation-cancel': 'Cancel invitation',
	'settings:invitation-resend-for': 'Resend to',
	'settings:invitation-cancel-for': 'Cancel for',
	'settings:invitation-cancel-title': 'Cancel the invitation?',
	'settings:invitation-owner-action-reason': 'Only an Owner can do this',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({
		t: (key: string, options?: { email?: string; name?: string }) =>
			`${LABELS[key] ?? key}${(options?.email ?? options?.name) ? ` ${options.email ?? options.name}` : ''}`,
	}),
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

// The API's answers for this viewer, closed or open.
const CLOSED = { canRevoke: false, canSend: false } as const;

const invitationOf = (
	isFullAccess = false,
	expiresAt: Date | null = null,
	answers: Pick<StaffTenantInvitationRow, 'canRevoke' | 'canSend'> = {},
): StaffTenantInvitationRow => ({
	id: 'inv-1',
	email: 'pierre@acme.example',
	status: 'Pending',
	scope: 'Tenant',
	roleName: null,
	roles: [{ id: 'r1', name: 'Editors', isFullAccess, isDefault: false }],
	roleNames: ['Editors'],
	invitedByName: 'Admin',
	acceptedAt: null,
	createdAt: null,
	expiresAt,
	...answers,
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
		fireEvent.click(screen.getByTestId('tenant-invitation-action-resend'));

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
		fireEvent.click(screen.getByTestId('tenant-invitation-action-cancel'));

		expect(mocks.remove).not.toHaveBeenCalled();
		fireEvent.click(
			within(await screen.findByRole('alertdialog')).getByRole('button', {
				name: 'Cancel invitation',
			}),
		);
		await vi.waitFor(() => expect(mocks.remove).toHaveBeenCalledTimes(1));
	});

	test('a refusal is shown with its cause and the list is refreshed', async () => {
		mocks.remove.mockRejectedValue({
			responseStatusCode: 403,
			translationKey: 'cannot-act-on-owner-invitation',
			title: 'Only a member with full access can cancel or resend',
		});
		const { invalidate } = renderRow();
		fireEvent.click(screen.getByTestId('tenant-invitation-action-cancel'));
		fireEvent.click(
			within(await screen.findByRole('alertdialog')).getByRole('button', {
				name: 'Cancel invitation',
			}),
		);

		await vi.waitFor(() => expect(mocks.display).toHaveBeenCalledTimes(1));
		expect(mocks.display).toHaveBeenCalledWith(
			expect.objectContaining({
				kind: 'error',
				translationKey: 'cannot-act-on-owner-invitation',
			}),
		);
		await vi.waitFor(() => expect(invalidate).toHaveBeenCalled());
	});

	test('each entry needs its own permission, none means nothing at all', () => {
		renderRow(
			invitationOf(),
			actorOf(new Set([TENANT_PERMISSION.invitationsResend])),
		);

		expect(screen.getByTestId('tenant-invitation-action-resend')).toBeTruthy();
		expect(screen.queryByTestId('tenant-invitation-action-cancel')).toBeNull();
		cleanup();

		renderRow(invitationOf(), actorOf(new Set()));
		expect(screen.queryByRole('button')).toBeNull();
	});

	test('an invitation the API closes stays visible but closed, with its reason', () => {
		renderRow(invitationOf(true, null, CLOSED), actorOf(ALL, false));

		const resend = screen.getByTestId('tenant-invitation-action-resend');
		const cancel = screen.getByTestId('tenant-invitation-action-cancel');
		expect(resend.getAttribute('aria-disabled')).toBe('true');
		expect(cancel.getAttribute('aria-disabled')).toBe('true');
		expect(resend.textContent).toContain('Only an Owner can do this');
		// A touch screen opens no tooltip: the reason is also written on the page.
		expect(
			screen.getByText('Only an Owner can do this', { selector: 'p' }).tagName,
		).toBe('P');
		fireEvent.click(resend);
		fireEvent.click(cancel);
		expect(mocks.resend).not.toHaveBeenCalled();
		expect(screen.queryByRole('alertdialog')).toBeNull();
	});

	test('an invitation the API leaves open can be acted on, even one granting Owner', () => {
		renderRow(
			invitationOf(true, null, { canRevoke: true, canSend: true }),
			actorOf(ALL, true),
		);

		const resend = screen.getByTestId('tenant-invitation-action-resend');
		expect(resend.getAttribute('aria-disabled')).not.toBe('true');
		expect(screen.queryByText('Only an Owner can do this')).toBeNull();
	});

	test("a closed one says it is unavailable with the viewer's access when no Owner role is involved", () => {
		renderRow(invitationOf(false, null, CLOSED));

		expect(
			screen.getByTestId('tenant-invitation-action-resend').textContent,
		).toContain('common:role-unavailable-for-you');
	});

	test('no answer from the API closes nothing', () => {
		renderRow(invitationOf(true, null, {}), actorOf(ALL, false));

		expect(
			screen
				.getByTestId('tenant-invitation-action-resend')
				.getAttribute('aria-disabled'),
		).not.toBe('true');
	});

	test('each button is named after the action and the person', () => {
		renderRow();

		expect(
			screen.getByRole('button', { name: 'Resend to pierre@acme.example' }),
		).toBeTruthy();
		expect(
			screen.getByRole('button', { name: 'Cancel for pierre@acme.example' }),
		).toBeTruthy();
	});

	test('an invitation whose end has passed offers neither resend nor cancel', () => {
		renderRow(invitationOf(false, new Date(Date.now() - 1000)));

		expect(screen.queryByRole('button')).toBeNull();
	});

	test('a refusal because it was accepted meanwhile also refreshes the members', async () => {
		mocks.resend.mockRejectedValue({
			responseStatusCode: 409,
			translationKey: 'invitation-token-already-accepted',
		});
		const { invalidate } = renderRow();
		fireEvent.click(screen.getByTestId('tenant-invitation-action-resend'));

		await vi.waitFor(() =>
			expect(invalidate).toHaveBeenCalledWith({
				queryKey: ['tenant', 'tenant-members', 'members'],
			}),
		);
	});

	test('on a phone the same entries are in the row menu, a closed one with its reason', async () => {
		renderRow(invitationOf(true, null, CLOSED), actorOf(ALL, false));
		fireEvent.click(
			screen.getByRole('button', { name: 'actions-for pierre@acme.example' }),
		);

		const item = await screen.findByTestId('tenant-invitation-menu-resend');
		expect(item.getAttribute('aria-disabled')).toBe('true');
		// The reason is written once under the entries, not inside each 32 px entry.
		expect(item.textContent).not.toContain('Only an Owner can do this');
		const reason = within(screen.getByRole('menu')).getByText(
			'Only an Owner can do this',
			{ selector: 'p' },
		);
		expect(reason.id).not.toBe('');
		expect(item.getAttribute('aria-describedby')).toBe(reason.id);
	});
});
