import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import {
	buildFindStaffTenantUsersQueryParameters,
	invalidateStaffTenantUsers,
	type StaffTenantUsersQueryVariables,
	staffTenantUsersApi,
	toStaffTenantInvitationBulkCreateSummary,
	toStaffTenantUserBulkActionSummary,
	toStaffTenantUserDetails,
	toStaffTenantUserRows,
} from '~/lib/query/staff-tenant-users';
import type { StubApiClient } from '~/test-helpers/stub-api-client';

import { TenantUserStatusObject } from '@org/client-ts/models/index';
import type {
	BulkCreateTenantInvitationsForTenantAsStaffCreated,
	BulkRemoveTenantUsersResult,
	TenantUserDetailsResult,
	TenantUserItem,
} from '@org/client-ts/models/index';

type BulkOutcome = {
	succeededCount: number;
	failedCount: number;
	failedItems: unknown[];
};

const mocks = vi.hoisted(() => ({
	getOrCreateStaffClient: vi.fn<(tenantId?: string) => StubApiClient>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateStaffClient: mocks.getOrCreateStaffClient,
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

beforeEach(() => {
	vi.clearAllMocks();
});

const fetchList = (variables: StaffTenantUsersQueryVariables) =>
	new QueryClient().query(staffTenantUsersApi.list.getFetchOptions(variables));

describe('staffTenantUsersApi.list', () => {
	test('keys a cursor page under the staff-tenants users root and sends the filters', async () => {
		const get = vi
			.fn<(config: unknown) => Promise<{ data: TenantUserItem[] }>>()
			.mockResolvedValue({ data: [] });
		const byTenantId = vi.fn<(tenantId: string) => object>(() => ({
			users: { get },
		}));
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { tenants: { byTenantId } },
		});

		const result = await fetchList({
			tenantId: 'tenant-001',
			q: ' alex ',
			status: ' Active ',
			sortId: ' email ',
			sortOrder: 'asc',
			cursor: ' page-2 ',
			size: 50,
		});

		expect(staffTenantUsersApi.list.getKey({ tenantId: 'tenant-001' })).toEqual(
			['staff', 'staff-tenants', 'users', 'list', { tenantId: 'tenant-001' }],
		);
		expect(byTenantId).toHaveBeenCalledWith('tenant-001');
		expect(get).toHaveBeenCalledWith({
			queryParameters: {
				q: 'alex',
				status: 'Active',
				sortId: 'email',
				sortOrder: 'asc',
				cursor: 'page-2',
				limit: '50',
			},
		});
		expect(result).toEqual({ data: [] });
	});
});

describe('staffTenantUsersApi.detail', () => {
	test('reads one user of the tenant and keys it under the users detail leaf', async () => {
		const get = vi
			.fn<() => Promise<TenantUserDetailsResult>>()
			.mockResolvedValue({ id: 'user-1', email: 'alex@example.com' });
		const byUserId = vi.fn<(userId: string) => object>(() => ({ get }));
		const byTenantId = vi.fn<(tenantId: string) => object>(() => ({
			users: { byUserId },
		}));
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { tenants: { byTenantId } },
		});

		await new QueryClient().query(
			staffTenantUsersApi.detail.getFetchOptions({
				tenantId: 'tenant-001',
				userId: 'user-1',
			}),
		);

		expect(
			staffTenantUsersApi.detail.getKey({
				tenantId: 'tenant-001',
				userId: 'user-1',
			}),
		).toEqual([
			'staff',
			'staff-tenants',
			'users',
			'detail',
			{ tenantId: 'tenant-001', userId: 'user-1' },
		]);
		expect(byTenantId).toHaveBeenCalledWith('tenant-001');
		expect(byUserId).toHaveBeenCalledWith('user-1');
	});
});

describe('buildFindStaffTenantUsersQueryParameters', () => {
	test('trims supported values and stringifies page size', () => {
		expect(
			buildFindStaffTenantUsersQueryParameters({
				q: ' alex ',
				sortId: ' email ',
				sortOrder: 'asc',
				cursor: ' user-123 ',
				size: 50,
			}),
		).toEqual({
			q: 'alex',
			sortId: 'email',
			sortOrder: 'asc',
			cursor: 'user-123',
			limit: '50',
		});
	});

	test('forwards the access CSV and omits it when blank', () => {
		expect(
			buildFindStaffTenantUsersQueryParameters({ access: ' full_access ' })
				.access,
		).toBe('full_access');
		expect(
			buildFindStaffTenantUsersQueryParameters({ access: '' }).access,
		).toBeUndefined();
	});

	test('omits blank or invalid values', () => {
		expect(
			buildFindStaffTenantUsersQueryParameters({
				q: '   ',
				sortId: '',
				sortOrder: undefined,
				cursor: ' ',
				size: 0,
			}),
		).toEqual({});
	});
});

describe('staffTenantUsersApi.bulkInvite', () => {
	test('posts the wrapped invitations and owns its feedback locally', async () => {
		const post = vi
			.fn<(body: unknown) => Promise<BulkOutcome>>()
			.mockResolvedValue({
				succeededCount: 1,
				failedCount: 0,
				failedItems: [],
			});
		const byTenantId = vi.fn<(tenantId: string) => object>(() => ({
			users: { invitations: { bulk: { post } } },
		}));
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { tenants: { byTenantId } },
		});

		const result = await staffTenantUsersApi.bulkInvite.mutationFn({
			tenantId: 'tenant-001',
			invitations: [
				{ email: '  alice@example.com  ', roleIds: ['role-1', 'role-2'] },
			],
		});

		expect(byTenantId).toHaveBeenCalledWith('tenant-001');
		expect(post.mock.calls[0]?.[0]).toMatchObject({
			invitations: {
				value: [
					{
						value: {
							email: { value: 'alice@example.com' },
							roleIds: {
								value: [{ value: 'role-1' }, { value: 'role-2' }],
							},
						},
					},
				],
			},
		});
		expect(result).toMatchObject({ succeededCount: 1, failedCount: 0 });
		expect(staffTenantUsersApi.bulkInvite.getOptions().meta).toEqual({
			silentSuccess: true,
			skipGlobalErrorHandler: true,
			validationHandledByForm: true,
		});
	});
});

describe('staffTenantUsersApi.update', () => {
	test('trims the identity fields and strips the API origin off an avatar URL', async () => {
		const patch = vi
			.fn<(body: unknown) => Promise<TenantUserDetailsResult>>()
			.mockResolvedValue({ id: 'user-1', email: 'alex@example.com' });
		const byUserId = vi.fn<(userId: string) => object>(() => ({ patch }));
		const byTenantId = vi.fn<(tenantId: string) => object>(() => ({
			users: { byUserId },
		}));
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { tenants: { byTenantId } },
		});

		await staffTenantUsersApi.update.mutationFn({
			tenantId: 'tenant-001',
			userId: 'user-1',
			firstName: ' Alex ',
			lastName: '   ',
			avatarUrl: 'https://api.example.test/files/uploads/2026/07/alex.png',
		});

		expect(patch.mock.calls[0]?.[0]).toMatchObject({
			firstName: { value: 'Alex' },
			lastName: null,
			avatarUrl: { value: '/files/uploads/2026/07/alex.png' },
		});
		expect(staffTenantUsersApi.update.getOptions().meta).toEqual({
			successMessage: 'tenant-user-updated-success',
			validationHandledByForm: true,
		});
	});

	test('omits fields the caller left undefined', async () => {
		const patch = vi
			.fn<(body: unknown) => Promise<TenantUserDetailsResult>>()
			.mockResolvedValue({ id: 'user-1', email: 'alex@example.com' });
		const byUserId = vi.fn<(userId: string) => object>(() => ({ patch }));
		const byTenantId = vi.fn<(tenantId: string) => object>(() => ({
			users: { byUserId },
		}));
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { tenants: { byTenantId } },
		});

		await staffTenantUsersApi.update.mutationFn({
			tenantId: 'tenant-001',
			userId: 'user-1',
		});

		expect(patch.mock.calls[0]?.[0]).toEqual({});
	});
});

describe('toStaffTenantInvitationBulkCreateSummary', () => {
	test('normalizes counts and keeps failed invitee identity plus translation key', () => {
		const result: BulkCreateTenantInvitationsForTenantAsStaffCreated = {
			succeededCount: 1,
			failedCount: 1,
			failedItems: [
				{
					index: 1,
					email: ' bob@example.com ',
					reason: 'Raw server reason, at most 5',
					translationKey: 'pending-invitation-exists',
				},
				{
					index: 2,
					email: 'cy@example.com',
					reason: 'Limit of 5 people reached',
					translationKey: 'tenant-seat-limit-reached',
					limit: 5,
				},
				{
					index: 3,
					email: 'di@example.com',
					reason: 'An invitee can have at most 4 roles',
					translationKey: 'too-many-roles-for-invitee',
				},
			],
		};

		expect(toStaffTenantInvitationBulkCreateSummary(result)).toEqual({
			succeededCount: 1,
			failedCount: 1,
			failedItems: [
				{
					index: 1,
					email: 'bob@example.com',
					translationKey: 'pending-invitation-exists',
					limit: null,
				},
				{
					index: 2,
					email: 'cy@example.com',
					translationKey: 'tenant-seat-limit-reached',
					limit: 5,
				},
				{
					index: 3,
					email: 'di@example.com',
					translationKey: 'too-many-roles-for-invitee',
					limit: 4,
				},
			],
		});
	});
});

describe('toStaffTenantUserRows', () => {
	test('normalizes API items, builds display names, and skips rows without usable ids', () => {
		const items: TenantUserItem[] = [
			{
				id: 'user-1',
				userAccountId: 'account-1',
				firstName: ' Alex ',
				lastName: ' Johnson ',
				email: ' alex@example.com ',
				isFullAccess: true,
				canBeChanged: false,
				roles: ['Owner'],
				roleItems: [
					{
						id: 'role-owner',
						name: 'Owner',
						isDefault: false,
						isFullAccess: true,
					},
				],
				status: TenantUserStatusObject.Active,
				avatarUrl: ' https://example.com/alex.png ',
			},
			{
				id: '',
				userAccountId: 'account-skip',
				firstName: 'Skip',
				lastName: 'Me',
				email: 'skip@example.com',
				isFullAccess: false,
				roles: [],
				status: TenantUserStatusObject.Active,
			},
			{
				id: 'user-2',
				userAccountId: 'account-2',
				firstName: ' ',
				lastName: null,
				email: ' second@example.com ',
				isFullAccess: false,
				roles: [],
				status: null,
				avatarUrl: null,
			},
		];

		expect(toStaffTenantUserRows(items)).toEqual([
			{
				id: 'user-1',
				userAccountId: 'account-1',
				firstName: 'Alex',
				lastName: 'Johnson',
				email: 'alex@example.com',
				isFullAccess: true,
				canBeChanged: false,
				canBeEdited: true,
				roles: ['Owner'],
				roleItems: [
					{
						id: 'role-owner',
						name: 'Owner',
						isDefault: false,
						isFullAccess: true,
					},
				],
				status: TenantUserStatusObject.Active,
				avatarUrl: 'https://example.com/alex.png',
				displayName: 'Alex Johnson',
			},
			{
				id: 'user-2',
				userAccountId: 'account-2',
				firstName: null,
				lastName: null,
				email: 'second@example.com',
				isFullAccess: false,
				// No answer: nothing is closed.
				canBeChanged: true,
				canBeEdited: true,
				roles: [],
				roleItems: [],
				status: null,
				avatarUrl: null,
				displayName: 'second@example.com',
			},
		]);
	});

	// step4b-review BLOCKER 1: the global user id and the tenant membership
	// (user_account_id) are independent UUIDs. A row must carry both, and they
	// must never be silently collapsed into the same value.
	test('keeps id (global user id) and userAccountId (tenant membership id) as distinct fields', () => {
		const [row] = toStaffTenantUserRows([
			{
				id: 'user-3',
				userAccountId: 'account-3',
				firstName: 'Rae',
				lastName: 'Lee',
				email: 'rae@example.com',
				isFullAccess: false,
				roles: [],
				status: TenantUserStatusObject.Active,
			},
		]);

		expect(row?.id).toBe('user-3');
		expect(row?.userAccountId).toBe('account-3');
		expect(row?.userAccountId).not.toBe(row?.id);
	});

	// step4b-review BLOCKER 1: a row missing `userAccountId` is just as
	// malformed as one missing `id`/`email` — dropped rather than letting a
	// caller fall back to the wrong identity domain for membership ops.
	test('drops a row with a blank/missing userAccountId', () => {
		const items: TenantUserItem[] = [
			{
				id: 'user-6',
				userAccountId: '',
				firstName: 'No',
				lastName: 'Account',
				email: 'no-account@example.com',
				isFullAccess: false,
				roles: [],
				status: 'Active',
			},
			{
				id: 'user-7',
				userAccountId: null,
				firstName: 'Also',
				lastName: 'Missing',
				email: 'also-missing@example.com',
				isFullAccess: false,
				roles: [],
				status: 'Active',
			},
		];

		expect(toStaffTenantUserRows(items)).toEqual([]);
	});

	test('resolves a root-relative /files/ avatarUrl against the API origin', () => {
		const [row] = toStaffTenantUserRows([
			{
				id: 'user-3',
				userAccountId: 'account-3',
				firstName: 'Rae',
				lastName: 'Lee',
				email: 'rae@example.com',
				isFullAccess: false,
				roles: [],
				status: TenantUserStatusObject.Active,
				avatarUrl: '/files/uploads/2026/07/alex.png',
			},
		]);

		expect(row?.avatarUrl).toBe(
			'https://api.example.test/files/uploads/2026/07/alex.png',
		);
	});

	// shell-r5-F3: a row missing its required `email` (the fallback identity
	// `getDisplayName` reads when no name is set) used to be kept with a
	// `'—'` placeholder a staff admin can't distinguish from real data. It
	// must be dropped instead.
	test('drops a row with a blank/missing email rather than fabricating a placeholder', () => {
		const items: TenantUserItem[] = [
			{
				id: 'user-4',
				userAccountId: 'account-4',
				firstName: 'Nobody',
				lastName: 'Home',
				email: '   ',
				isFullAccess: false,
				roles: [],
				status: TenantUserStatusObject.Active,
			},
			{
				id: 'user-5',
				userAccountId: 'account-5',
				email: null,
			},
		];

		expect(toStaffTenantUserRows(items)).toEqual([]);
	});
});

describe('toStaffTenantUserDetails', () => {
	test('normalizes a detail payload and builds a stable display name', () => {
		const result = toStaffTenantUserDetails({
			id: ' user-9 ',
			email: ' owner@publyapp.local ',
			firstName: ' Owner ',
			lastName: ' User ',
			avatarUrl: ' https://example.com/avatar.png ',
			isFullAccess: true,
			canBeChanged: false,
			roles: ['Owner'],
			status: TenantUserStatusObject.Active,
			tenantId: ' 11111111-1111-1111-1111-111111111111 ',
			createdAt: new Date('invalid'),
		} as TenantUserDetailsResult);

		expect(result).toEqual({
			id: 'user-9',
			email: 'owner@publyapp.local',
			firstName: 'Owner',
			lastName: 'User',
			avatarUrl: 'https://example.com/avatar.png',
			isFullAccess: true,
			canBeChanged: false,
			canBeEdited: true,
			roles: ['Owner'],
			status: 'Active',
			tenantId: '11111111-1111-1111-1111-111111111111',
			createdAt: null,
			updatedAt: null,
			displayName: 'Owner User',
		});
	});

	test('preserves and trims tenant membership status values for lifecycle UI decisions', () => {
		const result = toStaffTenantUserDetails({
			id: ' user-9 ',
			email: ' owner@publyapp.local ',
			isFullAccess: true,
			roles: ['Owner'],
			status: TenantUserStatusObject.Suspended,
			createdAt: new Date('2026-07-01T09:00:00Z'),
		} as TenantUserDetailsResult);

		expect(result?.status).toBe('Suspended');
	});

	test('returns null when the payload has no usable id', () => {
		expect(
			toStaffTenantUserDetails({
				id: ' ',
				email: 'owner@publyapp.local',
			} as TenantUserDetailsResult),
		).toBeNull();
	});

	// shell-r5-F3: a payload missing its required `email` used to be treated
	// as present-but-blank, letting `displayName` fabricate a `'—'`
	// placeholder. It must be treated the same as "not found" instead.
	test('returns null when the payload has no usable email', () => {
		expect(
			toStaffTenantUserDetails({
				id: 'user-9',
				email: '   ',
			} as TenantUserDetailsResult),
		).toBeNull();
	});
});

describe('staffTenantUsersApi.remove', () => {
	test('calls the generated delete mutation for tenant-user removal', async () => {
		const removeUser = vi
			.fn<() => Promise<{ key: string; message: string }>>()
			.mockResolvedValue({
				key: 'tenant-user-removed-success',
				message: 'Tenant user was removed',
			});
		const byUserId = vi.fn<(userId: string) => object>(() => ({
			delete: removeUser,
		}));
		const byTenantId = vi.fn<(tenantId: string) => object>(() => ({
			users: { byUserId },
		}));
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { tenants: { byTenantId } },
		});

		const result = await staffTenantUsersApi.remove.mutationFn({
			tenantId: 'tenant-001',
			userId: 'user-999',
		});

		expect(staffTenantUsersApi.remove.getKey()).toEqual([
			'staff',
			'staff-tenants',
			'users',
			'remove',
		]);
		expect(byTenantId).toHaveBeenCalledWith('tenant-001');
		expect(byUserId).toHaveBeenCalledWith('user-999');
		expect(removeUser).toHaveBeenCalledTimes(1);
		expect(result).toEqual({
			key: 'tenant-user-removed-success',
			message: 'Tenant user was removed',
		});
	});
});

describe('staffTenantUsersApi.bulkRemove', () => {
	test('posts the wrapped user ids and owns its feedback locally', async () => {
		const bulkRemovePost = vi
			.fn<(body: unknown) => Promise<BulkOutcome>>()
			.mockResolvedValue({
				succeededCount: 1,
				failedCount: 0,
				failedItems: [],
			});
		const users = { bulkRemove: { post: bulkRemovePost } };
		const byTenantId = vi.fn<(tenantId: string) => object>(() => ({ users }));
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { tenants: { byTenantId } },
		});

		const result = await staffTenantUsersApi.bulkRemove.mutationFn({
			tenantId: 'tenant-001',
			userIds: ['user-1', 'user-2'],
		});

		expect(byTenantId).toHaveBeenCalledWith('tenant-001');
		expect(bulkRemovePost.mock.calls[0]?.[0]).toMatchObject({
			userIds: { value: [{ value: 'user-1' }, { value: 'user-2' }] },
		});
		expect(result).toEqual({
			succeededCount: 1,
			failedCount: 0,
			failedItems: [],
		});
		expect(staffTenantUsersApi.bulkRemove.getOptions().meta).toEqual({
			silentSuccess: true,
			skipGlobalErrorHandler: true,
		});
	});
});

describe('toStaffTenantUserBulkActionSummary', () => {
	test('normalizes counts and failed items, unescaping the error field', () => {
		const result: BulkRemoveTenantUsersResult = {
			succeededCount: 2,
			failedCount: 1,
			failedItems: [
				{
					userId: 'user-3',
					errorEscaped: 'Cannot remove the last admin from the tenant',
				},
			],
		};

		expect(toStaffTenantUserBulkActionSummary(result)).toEqual({
			succeededCount: 2,
			failedCount: 1,
			failedItems: [
				{
					userId: 'user-3',
					error: 'Cannot remove the last admin from the tenant',
				},
			],
		});
	});

	test('defaults to zero counts and an empty list for an empty payload', () => {
		expect(toStaffTenantUserBulkActionSummary(undefined)).toEqual({
			succeededCount: 0,
			failedCount: 0,
			failedItems: [],
		});
	});
});

describe('staffTenantUsersApi.export', () => {
	test('calls the generated export endpoint with the selected ids', async () => {
		const buffer = new ArrayBuffer(4);
		const exportGet = vi
			.fn<(config: unknown) => Promise<ArrayBuffer>>()
			.mockResolvedValue(buffer);
		const users = { exportEscaped: { get: exportGet } };
		const byTenantId = vi.fn<(tenantId: string) => object>(() => ({ users }));
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { tenants: { byTenantId } },
		});

		const result = await staffTenantUsersApi.export.mutationFn({
			tenantId: 'tenant-001',
			q: ' alex ',
			ids: ['user-1'],
			language: 'fr',
		});

		expect(byTenantId).toHaveBeenCalledWith('tenant-001');
		expect(exportGet).toHaveBeenCalledWith({
			queryParameters: { q: 'alex', ids: 'user-1', language: 'fr' },
		});
		expect(result).toBe(buffer);
		expect(staffTenantUsersApi.export.getOptions().meta).toEqual({
			silentSuccess: true,
			skipGlobalErrorHandler: true,
		});
	});
});

describe('invalidateStaffTenantUsers', () => {
	test('invalidates the staff-tenants users family root', () => {
		const invalidateQueries = vi.fn<QueryClient['invalidateQueries']>();

		void invalidateStaffTenantUsers({ invalidateQueries } satisfies Pick<
			QueryClient,
			'invalidateQueries'
		>);

		expect(invalidateQueries).toHaveBeenCalledWith({
			queryKey: staffTenantUsersApi.getKey(),
		});
	});
});
