import { MutationObserver, QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { untypedToJson } from '~/lib/testing/untyped-node-json';
import type { StubApiClient } from '~/test-helpers/stub-api-client';

const mocks = vi.hoisted(() => ({
	get: vi.fn<(config?: unknown) => Promise<object | undefined>>(),
	post: vi.fn<(body: unknown) => Promise<object | undefined>>(),
	put: vi.fn<(body: unknown) => Promise<void>>(),
	byUserId: vi.fn<(userId: string) => object>(),
	byInvitationId: vi.fn<(id: string) => object>(),
	del: vi.fn<() => Promise<void>>(),
	resendPost: vi.fn<() => Promise<void>>(),
	getOrCreateClient: vi.fn<(tenantId: string) => StubApiClient>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({ getOrCreateClient: mocks.getOrCreateClient }),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

// eslint-disable-next-line import/first -- must follow the vi.mock call above
import {
	INVITE_EMAIL_FAILURE_KEYS,
	INVITE_ROLE_FAILURE_KEYS,
	refreshAfterInviteRefusal,
	TENANT_MEMBERS_PAGE_SIZE,
	type TenantMembersQueryVariables,
	tenantMembersApi,
} from './tenant-members';

const fetchMembers = (variables: TenantMembersQueryVariables) =>
	new QueryClient().query(tenantMembersApi.members.getFetchOptions(variables));

const fetchInvitations = (variables: TenantMembersQueryVariables) =>
	new QueryClient().query(
		tenantMembersApi.invitations.getFetchOptions(variables),
	);

const client = {
	users: {
		get: mocks.get,
		invite: { post: mocks.post },
		byUserId: mocks.byUserId,
	},
	invitations: { get: mocks.get, byInvitationId: mocks.byInvitationId },
};

beforeEach(() => {
	mocks.get.mockReset();
	mocks.post.mockReset();
	mocks.put.mockReset();
	mocks.byUserId.mockReset();
	mocks.byInvitationId.mockReset();
	mocks.byInvitationId.mockReturnValue({
		delete: mocks.del,
		resend: { post: mocks.resendPost },
	});
	mocks.byUserId.mockReturnValue({ roles: { put: mocks.put } });
	mocks.getOrCreateClient.mockReset();
	mocks.getOrCreateClient.mockReturnValue(client);
});

describe('tenantMembersApi.members', () => {
	test('keys each cursor page under the tenant', () => {
		expect(
			tenantMembersApi.members.getKey({
				tenantId: 'tenant-42',
				sortId: 'created_at',
				sortOrder: 'desc',
				cursor: 'cursor-2',
				size: 25,
			}),
		).toEqual([
			'tenant',
			'tenant-members',
			'members',
			{
				tenantId: 'tenant-42',
				sortId: 'created_at',
				sortOrder: 'desc',
				cursor: 'cursor-2',
				size: 25,
			},
		]);
	});

	test('fetches the requested page for the resolved tenant', async () => {
		mocks.get.mockResolvedValue({ data: [], nextCursor: null });

		const result = await fetchMembers({
			tenantId: 'tenant-42',
			sortId: 'created_at',
			sortOrder: 'desc',
			cursor: 'cursor-2',
			size: 25,
		});

		expect(result).toEqual({ data: [], nextCursor: null });
		expect(mocks.getOrCreateClient).toHaveBeenCalledWith('tenant-42');
		expect(mocks.get).toHaveBeenCalledWith({
			queryParameters: {
				q: undefined,
				sortId: 'created_at',
				sortOrder: 'desc',
				cursor: 'cursor-2',
				limit: '25',
				status: undefined,
			},
		});
	});

	test('falls back to the default page size without an explicit size', async () => {
		mocks.get.mockResolvedValue({ data: [], nextCursor: null });

		await fetchMembers({ tenantId: 'tenant-42' });

		expect(mocks.get).toHaveBeenCalledWith({
			queryParameters: expect.objectContaining({
				limit: String(TENANT_MEMBERS_PAGE_SIZE),
			}),
		});
	});

	test('throws when the API returns no roster payload', async () => {
		mocks.get.mockResolvedValue(undefined);

		await expect(fetchMembers({ tenantId: 'tenant-42' })).rejects.toThrow(
			'tenant members result was empty',
		);
	});
});

describe('tenantMembersApi.invitations', () => {
	test('keys each cursor page under the tenant', () => {
		expect(
			tenantMembersApi.invitations.getKey({
				tenantId: 'tenant-42',
				sortId: 'created_at',
				sortOrder: 'desc',
				cursor: 'cursor-3',
				size: 50,
			}),
		).toEqual([
			'tenant',
			'tenant-members',
			'invitations',
			{
				tenantId: 'tenant-42',
				sortId: 'created_at',
				sortOrder: 'desc',
				cursor: 'cursor-3',
				size: 50,
			},
		]);
	});

	test('sends no status filter so the API keeps its pending default', async () => {
		mocks.get.mockResolvedValue({ data: [], nextCursor: null });

		await fetchInvitations({
			tenantId: 'tenant-42',
			sortId: 'created_at',
			sortOrder: 'desc',
			cursor: 'cursor-3',
			size: 50,
		});

		expect(mocks.get).toHaveBeenCalledWith({
			queryParameters: {
				q: undefined,
				sortId: 'created_at',
				sortOrder: 'desc',
				cursor: 'cursor-3',
				limit: '50',
				status: undefined,
			},
		});
	});

	test('throws when the API returns no invitation payload', async () => {
		mocks.get.mockResolvedValue(undefined);

		await expect(fetchInvitations({ tenantId: 'tenant-42' })).rejects.toThrow(
			'tenant pending invitations result was empty',
		);
	});
});

describe('tenantMembersApi.invite', () => {
	const invite = (roleIds: string[]) =>
		new MutationObserver(
			new QueryClient(),
			tenantMembersApi.invite.getOptions(),
		).mutate({
			tenantId: 'tenant-42',
			email: 'pierre@acme.example',
			roleIds,
		});

	test('posts the e-mail and the role ids through the tenant client', async () => {
		mocks.post.mockResolvedValue({ invitationId: 'i1' });

		await invite(['role-1', 'role-2']);

		expect(mocks.getOrCreateClient).toHaveBeenCalledWith('tenant-42');
		expect(untypedToJson(mocks.post.mock.calls[0]?.[0])).toEqual({
			email: 'pierre@acme.example',
			roleIds: ['role-1', 'role-2'],
		});
	});

	test('toasts the success, leaves the e-mail refusals to the form', () => {
		const meta = tenantMembersApi.invite.getOptions().meta;

		expect(meta).toMatchObject({
			successMessage: 'invitation-sent-success',
			validationHandledByForm: true,
			silentFailureKeys: [
				...INVITE_EMAIL_FAILURE_KEYS,
				...INVITE_ROLE_FAILURE_KEYS,
			],
		});
		expect(INVITE_EMAIL_FAILURE_KEYS).toEqual([
			'user-already-member-of-tenant',
			'pending-invitation-exists',
			'user-has-staff-account',
			'tenant-seat-limit-reached',
		]);
		// The role refusals are told on the roles field in plain words, never as
		// the bare « Not found » / « Forbidden » of their response keys.
		expect(INVITE_ROLE_FAILURE_KEYS).toEqual([
			'not-found',
			'forbidden',
			'member-roles-owner-reserved',
			'too-many-roles-for-invitee',
			'cannot-give-role-with-unheld-permissions',
		]);
	});
});

describe('tenantMembersApi.changeRoles', () => {
	test('puts the whole new role set for that member through the tenant client', async () => {
		mocks.put.mockResolvedValue(undefined);

		await new MutationObserver(
			new QueryClient(),
			tenantMembersApi.changeRoles.getOptions(),
		).mutate({
			tenantId: 'tenant-42',
			userId: 'user-1',
			roleIds: ['r1', 'r2'],
			expectedRoleIds: ['r1'],
		});

		expect(mocks.getOrCreateClient).toHaveBeenCalledWith('tenant-42');
		expect(mocks.byUserId).toHaveBeenCalledWith('user-1');
		expect(untypedToJson(mocks.put.mock.calls[0]?.[0])).toEqual({
			roleIds: ['r1', 'r2'],
			expectedRoleIds: ['r1'],
		});
		expect(tenantMembersApi.changeRoles.getOptions().meta).toMatchObject({
			successMessage: 'tenant-user-roles-changed-success',
		});
	});
});

describe('tenantMembersApi invitation actions', () => {
	const run = (
		options: ReturnType<typeof tenantMembersApi.revokeInvitation.getOptions>,
	) =>
		new MutationObserver(new QueryClient(), options).mutate({
			tenantId: 'tenant-42',
			invitationId: 'inv-1',
		});

	test('cancel deletes that invitation through the tenant client', async () => {
		mocks.del.mockResolvedValue(undefined);

		await run(tenantMembersApi.revokeInvitation.getOptions());

		expect(mocks.getOrCreateClient).toHaveBeenCalledWith('tenant-42');
		expect(mocks.byInvitationId).toHaveBeenCalledWith('inv-1');
		expect(mocks.del).toHaveBeenCalledOnce();
	});

	test('resend posts to that invitation and each action toasts its success', async () => {
		mocks.resendPost.mockResolvedValue(undefined);

		await run(tenantMembersApi.resendInvitation.getOptions());

		expect(mocks.resendPost).toHaveBeenCalledOnce();
		expect(tenantMembersApi.revokeInvitation.getOptions().meta).toMatchObject({
			successMessage: 'tenant-invitation-cancelled-success',
		});
		expect(tenantMembersApi.resendInvitation.getOptions().meta).toMatchObject({
			successMessage: 'resend-invitation-success',
		});
	});
});

describe('refreshAfterInviteRefusal', () => {
	const refresh = (status: number, translationKey: string) => {
		const invalidateQueries = vi.fn<QueryClient['invalidateQueries']>();
		void refreshAfterInviteRefusal(
			{ invalidateQueries },
			{ status, translationKey },
		);

		return invalidateQueries.mock.calls.length;
	};

	test.each([
		[422, 'not-found'],
		[409, 'user-already-member-of-tenant'],
		[409, 'pending-invitation-exists'],
	])('a refusal %s %s refreshes the stale list', (status, key) => {
		expect(refresh(status, key)).toBeGreaterThan(0);
	});

	test('another refusal refreshes nothing', () => {
		expect(refresh(403, 'forbidden')).toBe(0);
	});
});
