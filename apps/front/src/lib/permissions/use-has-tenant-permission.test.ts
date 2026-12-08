/**
 * @vitest-environment jsdom
 */
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	workspaceTenantId: undefined as string | null | undefined,
	userAuthDataGet:
		vi.fn<(args: unknown) => Promise<{ tenantPermissionKeys: string[] }>>(),
}));

vi.mock('~/lib/query/tenants-for-picker', () => ({
	useResolvedWorkspaceTenantId: () => mocks.workspaceTenantId,
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateSessionClient: () => ({
			auth: { userAuthData: { get: mocks.userAuthDataGet } },
		}),
	}),
}));

import {
	clearActiveQueryClient,
	createWrapper,
	getActiveQueryClient,
} from '~/test-helpers/create-query-wrapper';

import {
	useCanManageSocialAccounts,
	useHasTenantPermission,
} from './use-has-tenant-permission';

const renderHookWithQueryClient = <TProps, TResult>(
	hook: (props: TProps) => TResult,
) => renderHook(hook, { wrapper: createWrapper() });

afterEach(async () => {
	await getActiveQueryClient()?.cancelQueries();
	const queries = getActiveQueryClient()?.getQueryCache().getAll() ?? [];

	// useQuery registers a query object in the cache even when disabled
	// (enabled: false → state=pending, fetchStatus=idle). The hook always
	// registers one, so a genuinely empty cache means the hook never ran.
	// The count makes the guard explicit: it must examine at least one
	// query. Without it, an empty cache would let the for...of loop pass
	// vacuously — the assertion would never execute.
	expect(queries.length).toBeGreaterThan(0);

	for (const query of queries) {
		expect(query.state.fetchStatus).not.toBe('fetching');
	}

	cleanup();
	clearActiveQueryClient();
});

beforeEach(() => {
	vi.clearAllMocks();
	mocks.workspaceTenantId = 'tenant-1';
	mocks.userAuthDataGet.mockResolvedValue({
		tenantPermissionKeys: ['*'],
	});
});

describe('useHasTenantPermission', () => {
	test('ItShouldFetchAuthDataScopedToTheWorkspaceTenant', async () => {
		const { result } = renderHookWithQueryClient(() =>
			useHasTenantPermission('tenant.socialaccounts.manage'),
		);

		await waitFor(() => expect(result.current).toBe(true));

		expect(mocks.userAuthDataGet).toHaveBeenCalledWith({
			queryParameters: { tenantId: 'tenant-1' },
		});
	});

	test('ItShouldReturnFalseWhileTheKeysLoad', () => {
		mocks.userAuthDataGet.mockReturnValue(new Promise(() => {}));

		const { result } = renderHookWithQueryClient(() =>
			useHasTenantPermission('tenant.posts.view'),
		);

		expect(result.current).toBe(false);
		expect(mocks.userAuthDataGet).toHaveBeenCalled();
	});

	test('ItShouldReturnFalseWithoutTheKey', async () => {
		mocks.userAuthDataGet.mockResolvedValue({
			tenantPermissionKeys: ['tenant.posts.view'],
		});

		const { result } = renderHookWithQueryClient(() =>
			useHasTenantPermission('tenant.socialaccounts.manage'),
		);

		await waitFor(() => expect(mocks.userAuthDataGet).toHaveBeenCalledTimes(1));
		expect(result.current).toBe(false);
	});

	test('ItShouldReturnTrueWithTheExactKey', async () => {
		mocks.userAuthDataGet.mockResolvedValue({
			tenantPermissionKeys: ['tenant.socialaccounts.manage'],
		});

		const { result } = renderHookWithQueryClient(() =>
			useHasTenantPermission('tenant.socialaccounts.manage'),
		);

		await waitFor(() => expect(result.current).toBe(true));
	});

	test('ItShouldStayIdleWithoutAWorkspaceTenant', () => {
		mocks.workspaceTenantId = null;

		const { result } = renderHookWithQueryClient(() =>
			useHasTenantPermission('tenant.socialaccounts.manage'),
		);

		expect(result.current).toBe(false);
		expect(mocks.userAuthDataGet).not.toHaveBeenCalled();
	});

	test('ItShouldReturnFalseForEmptyKeySet', async () => {
		mocks.userAuthDataGet.mockResolvedValue({ tenantPermissionKeys: [] });

		const { result } = renderHookWithQueryClient(() =>
			useHasTenantPermission('tenant.socialaccounts.view'),
		);

		await waitFor(() => expect(mocks.userAuthDataGet).toHaveBeenCalledTimes(1));
		expect(result.current).toBe(false);
	});
});

describe('social slice convenience wrappers', () => {
	test('ItShouldGateManageOnTheManageKey', async () => {
		mocks.userAuthDataGet.mockResolvedValue({
			tenantPermissionKeys: ['tenant.socialaccounts.manage'],
		});
		const manage = renderHookWithQueryClient(() =>
			useCanManageSocialAccounts(),
		);
		await waitFor(() => expect(manage.result.current).toBe(true));

		mocks.userAuthDataGet.mockResolvedValue({
			tenantPermissionKeys: ['tenant.socialaccounts.view'],
		});
		const viewOnly = renderHookWithQueryClient(() =>
			useCanManageSocialAccounts(),
		);
		await waitFor(() => expect(viewOnly.result.current).toBe(false));
	});
});
