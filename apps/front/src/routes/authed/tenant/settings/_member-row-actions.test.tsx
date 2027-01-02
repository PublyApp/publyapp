/**
 * @vitest-environment jsdom
 */
import {
	QueryClient,
	QueryClientProvider,
	MutationCache,
} from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { TENANT_PERMISSION } from '~/lib/permissions/effective-permissions';
import type { TestLabelMap } from '~/lib/testing/test-label-map';

import type { MutationFeedbackIntent } from '@org/shared-ts/lib/mutation-feedback/types';

const mocks = vi.hoisted(() => ({
	suspend: vi.fn<() => Promise<object | undefined>>(),
	reactivate: vi.fn<() => Promise<object | undefined>>(),
	remove: vi.fn<() => Promise<void>>(),
	byUserId: vi.fn<(userId: string) => object>(),
	display: vi.fn<(intent: MutationFeedbackIntent) => Promise<void>>(() =>
		Promise.resolve(),
	),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateClient: () => ({ users: { byUserId: mocks.byUserId } }),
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
	'common:suspend': 'Suspend',
	'common:reactivate': 'Reactivate',
	'common:remove-user-from-tenant': 'Remove from organization',
	'member-suspend-title': 'Suspend Ada?',
	'member-self-action-hint': 'Not your own account',
	'settings:member-change-roles': 'Change roles',
};

vi.mock('react-i18next', () => ({
	useTranslation: () => ({ t: (key: string) => LABELS[key] ?? key }),
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { handleMutationError, handleMutationSuccess } from '~/router';

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import {
	canChangeMemberRoles,
	getMemberActionAvailability,
	type MemberActor,
} from './_member-action-availability';
import { MemberRowActions } from './_member-row-actions';

const ALL = new Set<string>([
	TENANT_PERMISSION.membersSuspend,
	TENANT_PERMISSION.membersRemove,
]);
const canOf =
	(granted: Set<string>): MemberActor['can'] =>
	(...keys) =>
		keys.every((key) => granted.has(key));

const actorOf = (overrides: Partial<MemberActor> = {}): MemberActor => ({
	userId: 'me',
	can: canOf(ALL),
	...overrides,
});

const memberOf = (overrides = {}) => ({
	id: 'user-1',
	displayName: 'Ada Lovelace',
	canBeChanged: true,
	status: 'Active' as string | null,
	...overrides,
});

const ROLES = new Set<string>([
	TENANT_PERMISSION.membersManage,
	TENANT_PERMISSION.rolesAssignMembers,
	TENANT_PERMISSION.rolesView,
]);

describe('canChangeMemberRoles', () => {
	test('needs both gates of the API route and the roles list the picker reads', () => {
		const only = (key: string) => actorOf({ can: canOf(new Set([key])) });

		expect(
			canChangeMemberRoles(memberOf(), actorOf({ can: canOf(ROLES) })),
		).toBe(true);
		expect(
			canChangeMemberRoles(memberOf(), only(TENANT_PERMISSION.membersManage)),
		).toBe(false);
		expect(
			canChangeMemberRoles(
				memberOf(),
				only(TENANT_PERMISSION.rolesAssignMembers),
			),
		).toBe(false);
		// Without roles.view the picker could not list a role: no entry.
		const withoutRolesView = new Set(ROLES);
		withoutRolesView.delete(TENANT_PERMISSION.rolesView);
		expect(
			canChangeMemberRoles(
				memberOf(),
				actorOf({ can: canOf(withoutRolesView) }),
			),
		).toBe(false);
	});

	test('is open on the own row, closed on an owner row for a non-owner', () => {
		const actor = actorOf({ can: canOf(ROLES) });

		expect(canChangeMemberRoles(memberOf({ id: 'me' }), actor)).toBe(true);
		expect(canChangeMemberRoles(memberOf({ canBeChanged: false }), actor)).toBe(
			false,
		);
	});
});

describe('getMemberActionAvailability', () => {
	test('an active member can be suspended or removed, never reactivated', () => {
		expect(getMemberActionAvailability(memberOf(), actorOf())).toEqual({
			suspend: true,
			reactivate: false,
			remove: true,
		});
	});

	test('a suspended member can be reactivated or removed', () => {
		expect(
			getMemberActionAvailability(memberOf({ status: 'Suspended' }), actorOf()),
		).toEqual({ suspend: false, reactivate: true, remove: true });
	});

	test('a globally suspended member can only be removed', () => {
		expect(
			getMemberActionAvailability(
				memberOf({ status: 'GloballySuspended' }),
				actorOf(),
			),
		).toEqual({ suspend: false, reactivate: false, remove: true });
	});

	test('each permission gates its own actions', () => {
		const suspendOnly = actorOf({
			can: canOf(new Set([TENANT_PERMISSION.membersSuspend])),
		});
		const removeOnly = actorOf({
			can: canOf(new Set([TENANT_PERMISSION.membersRemove])),
		});
		const none = actorOf({ can: canOf(new Set()) });

		expect(getMemberActionAvailability(memberOf(), suspendOnly)).toEqual({
			suspend: true,
			reactivate: false,
			remove: false,
		});
		expect(getMemberActionAvailability(memberOf(), removeOnly)).toEqual({
			suspend: false,
			reactivate: false,
			remove: true,
		});
		expect(
			Object.values(getMemberActionAvailability(memberOf(), none)),
		).toEqual([false, false, false]);
	});

	test('the own row offers nothing', () => {
		const result = getMemberActionAvailability(
			memberOf({ id: 'me' }),
			actorOf(),
		);

		expect(Object.values(result)).toEqual([false, false, false]);
	});

	test('a member the API says the viewer may not change is closed, whatever the permissions', () => {
		const closed = memberOf({ canBeChanged: false });

		expect(
			Object.values(getMemberActionAvailability(closed, actorOf())),
		).toEqual([false, false, false]);
		expect(getMemberActionAvailability(memberOf(), actorOf()).remove).toBe(
			true,
		);
	});
});

const renderRow = (
	member = memberOf(),
	actor = actorOf(),
	onChangeRoles = vi.fn<(memberId: string) => void>(),
) => {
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
			<MemberRowActions
				tenantId="tenant-1"
				tenantName="Acme"
				member={member}
				actor={actor}
				onChangeRoles={onChangeRoles}
			>
				<MemberRowActions.ChangeRoles />
				<MemberRowActions.Reactivate />
				<MemberRowActions.Suspend />
				<MemberRowActions.Separator />
				<MemberRowActions.Remove />
			</MemberRowActions>
		</QueryClientProvider>,
	);
	return { invalidate, onChangeRoles };
};

const openMenu = () =>
	fireEvent.click(screen.getByRole('button', { name: 'actions-for' }));

beforeEach(() => {
	mocks.byUserId.mockReturnValue({
		suspend: { post: mocks.suspend },
		reactivate: { post: mocks.reactivate },
		delete: mocks.remove,
	});
	mocks.suspend.mockResolvedValue({});
	mocks.reactivate.mockResolvedValue({});
	mocks.remove.mockResolvedValue(undefined);
});

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe('MemberRowActions', () => {
	test('suspend asks first, then calls the API, refreshes the roster and toasts', async () => {
		const { invalidate } = renderRow();
		openMenu();
		fireEvent.click(await screen.findByTestId('tenant-member-action-suspend'));

		expect(mocks.suspend).not.toHaveBeenCalled();
		fireEvent.click(await screen.findByRole('button', { name: 'Suspend' }));

		await vi.waitFor(() => expect(mocks.suspend).toHaveBeenCalledTimes(1));
		expect(mocks.byUserId).toHaveBeenCalledWith('user-1');
		await vi.waitFor(() =>
			expect(invalidate).toHaveBeenCalledWith({
				queryKey: ['tenant', 'tenant-members', 'members'],
			}),
		);
		// The Roles page counts members per role: it is refreshed too.
		expect(invalidate).toHaveBeenCalledWith({
			queryKey: ['tenant', 'tenant-roles', 'roles'],
		});
		expect(mocks.display).toHaveBeenCalledWith(
			expect.objectContaining({ kind: 'success' }),
		);
	});

	test('reactivate and remove call their own endpoint', async () => {
		renderRow(memberOf({ status: 'Suspended' }));
		openMenu();
		fireEvent.click(
			await screen.findByTestId('tenant-member-action-reactivate'),
		);
		fireEvent.click(await screen.findByRole('button', { name: 'Reactivate' }));
		await vi.waitFor(() => expect(mocks.reactivate).toHaveBeenCalledTimes(1));
		cleanup();

		renderRow();
		openMenu();
		fireEvent.click(await screen.findByTestId('tenant-member-action-remove'));
		fireEvent.click(
			await screen.findByRole('button', { name: 'Remove from organization' }),
		);
		await vi.waitFor(() => expect(mocks.remove).toHaveBeenCalledTimes(1));
	});

	test('an API refusal is shown with its cause and the roster is refreshed', async () => {
		mocks.remove.mockRejectedValue({
			responseStatusCode: 409,
			translationKey: 'cannot-remove-last-admin',
			title: 'Cannot remove the last admin from the tenant',
		});
		const { invalidate } = renderRow();
		openMenu();
		fireEvent.click(await screen.findByTestId('tenant-member-action-remove'));
		fireEvent.click(
			await screen.findByRole('button', { name: 'Remove from organization' }),
		);

		await vi.waitFor(() => expect(mocks.display).toHaveBeenCalledTimes(1));
		expect(mocks.display).toHaveBeenCalledWith(
			expect.objectContaining({
				kind: 'error',
				translationKey: 'cannot-remove-last-admin',
			}),
		);
		// Refused: the roster is refreshed so the row shows its real state.
		await vi.waitFor(() => expect(invalidate).toHaveBeenCalled());
	});

	test('the own row has a disabled trigger with a reason and no menu', () => {
		renderRow(memberOf({ id: 'me' }));

		const trigger = screen.getByRole('button', { name: 'actions-for' });
		expect(trigger.getAttribute('aria-disabled')).toBe('true');
		fireEvent.click(trigger);
		expect(screen.queryByTestId('tenant-member-action-remove')).toBeNull();
	});

	test('change roles asks the page to open its drawer for that member', async () => {
		const { onChangeRoles } = renderRow(
			memberOf(),
			actorOf({ can: canOf(ROLES) }),
		);
		openMenu();
		fireEvent.click(
			await screen.findByTestId('tenant-member-action-change-roles'),
		);

		// The menu closes first, then the action runs: once.
		await vi.waitFor(() => expect(onChangeRoles).toHaveBeenCalledTimes(1));
		expect(onChangeRoles).toHaveBeenCalledWith('user-1');
	});

	test('the own row offers change roles and nothing else when both gates are held', async () => {
		renderRow(
			memberOf({ id: 'me' }),
			actorOf({ can: canOf(new Set([...ALL, ...ROLES])) }),
		);
		openMenu();

		expect(
			await screen.findByTestId('tenant-member-action-change-roles'),
		).toBeTruthy();
		expect(screen.queryByTestId('tenant-member-action-suspend')).toBeNull();
		expect(screen.queryByTestId('tenant-member-action-remove')).toBeNull();
	});

	test('a row with nothing to offer renders no menu at all', () => {
		renderRow(memberOf(), actorOf({ can: canOf(new Set()) }));

		expect(screen.queryByRole('button')).toBeNull();
	});
});
