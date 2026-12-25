/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import type { ApiClient } from '@org/client-ts/apiClient';

const mocks = vi.hoisted(() => ({
	scopeAuthDataGet: vi.fn<ApiClient['auth']['scopeAuthData']['get']>(),
	tenantId: 'tenant-1' as string | null,
	isPickerPending: false,
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateTenantScopeClient: () => ({
			auth: { scopeAuthData: { get: mocks.scopeAuthDataGet } },
		}),
	}),
}));

vi.mock('~/lib/query/tenants-for-picker', () => ({
	useResolvedWorkspaceTenantId: () => mocks.tenantId,
	useTenantsForPickerQuery: () => ({ isPending: mocks.isPickerPending }),
}));

// eslint-disable-next-line import/first
import { tenantPermissionsApi } from '~/lib/query/permissions-api';

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { TENANT_PERMISSION } from './effective-permissions';
import { usePermissions } from './use-permissions';

let queryClient: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
	<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

beforeEach(() => {
	queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	mocks.scopeAuthDataGet.mockReset();
	mocks.tenantId = 'tenant-1';
	mocks.isPickerPending = false;
});

describe('usePermissions(tenant)', () => {
	test('asks scope-auth-data once for the resolved tenant and grants its keys', async () => {
		mocks.scopeAuthDataGet.mockResolvedValue({
			permissions: [TENANT_PERMISSION.postsPublish],
		});
		const { result } = renderHook(() => usePermissions(), { wrapper });

		expect(result.current.status).toBe('pending');
		expect(result.current.can(TENANT_PERMISSION.postsPublish)).toBe(false);
		await waitFor(() => expect(result.current.status).toBe('ready'));
		expect(result.current.can(TENANT_PERMISSION.postsPublish)).toBe(true);
		expect(
			result.current.can(
				TENANT_PERMISSION.postsPublish,
				TENANT_PERMISSION.socialAccountsPublish,
			),
		).toBe(false);
		expect(mocks.scopeAuthDataGet).toHaveBeenCalledTimes(1);
		expect(mocks.scopeAuthDataGet).toHaveBeenCalledWith({
			queryParameters: { scope: 'tenant-1' },
		});
	});

	test('two hooks under one QueryClient share one request', async () => {
		mocks.scopeAuthDataGet.mockResolvedValue({
			permissions: [TENANT_PERMISSION.postsPublish],
		});
		const { result } = renderHook(
			() => [usePermissions(), usePermissions()] as const,
			{ wrapper },
		);

		await waitFor(() => expect(result.current[0].status).toBe('ready'));
		await waitFor(() => expect(result.current[1].status).toBe('ready'));
		expect(mocks.scopeAuthDataGet).toHaveBeenCalledTimes(1);
	});

	test('pins the session-stable cache contract and the key shape', async () => {
		mocks.scopeAuthDataGet.mockResolvedValue({});
		const { result } = renderHook(() => usePermissions(), { wrapper });
		await waitFor(() => expect(result.current.status).toBe('ready'));

		const key = tenantPermissionsApi.effective.getKey('tenant-1');
		const query = queryClient.getQueryCache().find({ queryKey: key });
		expect(query).toBeDefined();
		expect(query?.observers[0]?.options.staleTime).toBe(Infinity);
		expect(query?.observers[0]?.options.refetchOnWindowFocus).toBe(false);
	});

	test('a failed refetch keeps the stale permissions open', async () => {
		mocks.scopeAuthDataGet.mockResolvedValueOnce({
			permissions: [TENANT_PERMISSION.postsPublish],
		});
		const { result } = renderHook(() => usePermissions(), { wrapper });
		await waitFor(() => expect(result.current.status).toBe('ready'));

		mocks.scopeAuthDataGet.mockRejectedValue(new Error('boom'));
		await queryClient.refetchQueries({
			queryKey: tenantPermissionsApi.effective.getKey('tenant-1'),
		});

		await waitFor(() =>
			expect(
				queryClient.getQueryState(
					tenantPermissionsApi.effective.getKey('tenant-1'),
				)?.status,
			).toBe('error'),
		);
		expect(result.current.status).toBe('ready');
		expect(result.current.can(TENANT_PERMISSION.postsPublish)).toBe(true);
	});

	test('can stays referentially stable across re-renders', async () => {
		mocks.scopeAuthDataGet.mockResolvedValue({});
		const { result, rerender } = renderHook(() => usePermissions(), {
			wrapper,
		});
		await waitFor(() => expect(result.current.status).toBe('ready'));
		const before = result.current.can;
		rerender();
		expect(result.current.can).toBe(before);
	});

	test('organisations settled with none chosen: closed, and no longer pending', () => {
		mocks.tenantId = null;
		const { result } = renderHook(() => usePermissions(), { wrapper });

		expect(mocks.scopeAuthDataGet).not.toHaveBeenCalled();
		expect(result.current.status).toBe('error');
		expect(result.current.can(TENANT_PERMISSION.postsPublish)).toBe(false);
	});

	test('organisations in flight: no request, pending and closed', () => {
		mocks.tenantId = null;
		mocks.isPickerPending = true;
		const { result } = renderHook(() => usePermissions(), { wrapper });

		expect(mocks.scopeAuthDataGet).not.toHaveBeenCalled();
		expect(result.current.status).toBe('pending');
		expect(result.current.can(TENANT_PERMISSION.postsPublish)).toBe(false);
	});

	test('enabled: false: no request, closed even with a resolved tenant', () => {
		const { result } = renderHook(() => usePermissions({ enabled: false }), {
			wrapper,
		});

		expect(mocks.scopeAuthDataGet).not.toHaveBeenCalled();
		expect(result.current.status).toBe('pending');
		expect(result.current.can(TENANT_PERMISSION.postsPublish)).toBe(false);
	});

	test('enabled: false never reports a warm cached result as ready', async () => {
		mocks.scopeAuthDataGet.mockResolvedValue({
			permissions: [TENANT_PERMISSION.postsPublish],
		});
		const warm = renderHook(() => usePermissions(), { wrapper });
		await waitFor(() => expect(warm.result.current.status).toBe('ready'));
		warm.unmount();

		const { result } = renderHook(() => usePermissions({ enabled: false }), {
			wrapper,
		});
		expect(result.current.status).toBe('pending');
		expect(result.current.can(TENANT_PERMISSION.postsPublish)).toBe(false);
		expect(mocks.scopeAuthDataGet).toHaveBeenCalledTimes(1);
	});

	test('a rejected request becomes status error and stays closed', async () => {
		mocks.scopeAuthDataGet.mockRejectedValue(new Error('403'));
		const { result } = renderHook(() => usePermissions(), { wrapper });

		await waitFor(() => expect(result.current.status).toBe('error'));
		expect(result.current.can(TENANT_PERMISSION.postsPublish)).toBe(false);
	});

	test('an empty answer is an error, never "no permission at all"', async () => {
		mocks.scopeAuthDataGet.mockResolvedValue(undefined);
		const { result } = renderHook(() => usePermissions(), { wrapper });

		await waitFor(() => expect(result.current.status).toBe('error'));
		expect(result.current.status).not.toBe('ready');
		expect(result.current.can(TENANT_PERMISSION.postsPublish)).toBe(false);
	});
});
