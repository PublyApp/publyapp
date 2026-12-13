import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { StubApiClient } from '~/test-helpers/stub-api-client';

const mocks = vi.hoisted(() => ({
	get: vi.fn<(config?: unknown) => Promise<object | undefined>>(),
	getOrCreateClient: vi.fn<(tenantId: string) => StubApiClient>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({ getOrCreateClient: mocks.getOrCreateClient }),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

// eslint-disable-next-line import/first -- must follow the vi.mock call above
import {
	TENANT_MEMBERS_PAGE_SIZE,
	tenantMembersQueryOptions,
	tenantPendingInvitationsQueryOptions,
} from './tenant-members';

const client = {
	users: { get: mocks.get },
	invitations: { get: mocks.get },
};

beforeEach(() => {
	mocks.get.mockReset();
	mocks.getOrCreateClient.mockReset();
	mocks.getOrCreateClient.mockReturnValue(client);
});

describe('tenantMembersQueryOptions', () => {
	test('keys each cursor page under the tenant', () => {
		expect(
			tenantMembersQueryOptions.queryKey({
				tenantId: 'tenant-42',
				sortId: 'created_at',
				sortOrder: 'desc',
				cursor: 'cursor-2',
				size: 25,
			}),
		).toEqual([
			'tenant',
			'tenant-members',
			'tenant-42',
			{ cursor: 'cursor-2', size: 25, sortId: 'created_at', sortOrder: 'desc' },
		]);
	});

	test('fetches the requested page for the resolved tenant', async () => {
		mocks.get.mockResolvedValue({ data: [], nextCursor: null });

		const result = await tenantMembersQueryOptions.fetcher({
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

		await tenantMembersQueryOptions.fetcher({ tenantId: 'tenant-42' });

		expect(mocks.get).toHaveBeenCalledWith({
			queryParameters: expect.objectContaining({
				limit: String(TENANT_MEMBERS_PAGE_SIZE),
			}),
		});
	});

	test('refuses to fetch without a resolved tenant', async () => {
		await expect(
			tenantMembersQueryOptions.fetcher({ tenantId: null }),
		).rejects.toThrow('tenantId is required to create tenant-scoped client');
		expect(mocks.get).not.toHaveBeenCalled();
	});

	test('throws when the API returns no roster payload', async () => {
		mocks.get.mockResolvedValue(undefined);

		await expect(
			tenantMembersQueryOptions.fetcher({ tenantId: 'tenant-42' }),
		).rejects.toThrow('tenant members result was empty');
	});
});

describe('tenantPendingInvitationsQueryOptions', () => {
	test('keys each cursor page under the tenant', () => {
		expect(
			tenantPendingInvitationsQueryOptions.queryKey({
				tenantId: 'tenant-42',
				sortId: 'created_at',
				sortOrder: 'desc',
				cursor: 'cursor-3',
				size: 50,
			}),
		).toEqual([
			'tenant',
			'tenant-invitations',
			'tenant-42',
			{ cursor: 'cursor-3', size: 50, sortId: 'created_at', sortOrder: 'desc' },
		]);
	});

	test('sends no status filter so the API keeps its pending default', async () => {
		mocks.get.mockResolvedValue({ data: [], nextCursor: null });

		await tenantPendingInvitationsQueryOptions.fetcher({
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

		await expect(
			tenantPendingInvitationsQueryOptions.fetcher({ tenantId: 'tenant-42' }),
		).rejects.toThrow('tenant pending invitations result was empty');
	});
});
