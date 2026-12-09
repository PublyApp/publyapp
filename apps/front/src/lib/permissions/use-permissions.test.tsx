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
}));

// eslint-disable-next-line import/first -- must follow the vi.mock calls above
import { TENANT_PERMISSION } from './effective-permissions';
// eslint-disable-next-line import/first
import { usePermissions } from './use-permissions';

const wrapper = ({ children }: { children: ReactNode }) => {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
};

beforeEach(() => {
	mocks.scopeAuthDataGet.mockReset();
	mocks.tenantId = 'tenant-1';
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

	test('no resolved tenant: no request, closed', () => {
		mocks.tenantId = null;
		const { result } = renderHook(() => usePermissions(), { wrapper });

		expect(mocks.scopeAuthDataGet).not.toHaveBeenCalled();
		expect(result.current.status).toBe('pending');
		expect(result.current.can(TENANT_PERMISSION.postsPublish)).toBe(false);
	});

	test('a rejected request becomes status error and stays closed', async () => {
		mocks.scopeAuthDataGet.mockRejectedValue(new Error('403'));
		const { result } = renderHook(() => usePermissions(), { wrapper });

		await waitFor(() => expect(result.current.status).toBe('error'));
		expect(result.current.can(TENANT_PERMISSION.postsPublish)).toBe(false);
	});
});
