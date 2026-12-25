/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import type { ApiClient } from '@org/client-ts/apiClient';

const mocks = vi.hoisted(() => ({
	pickerGet: vi.fn<ApiClient['auth']['tenantsForPicker']['get']>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateTenantScopeClient: () => ({
			auth: { tenantsForPicker: { get: mocks.pickerGet } },
		}),
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

import { SELECTED_TENANT_STORAGE_KEY } from '~/lib/session/selected-tenant-storage';

import { useResolvedWorkspaceTenantId } from './tenants-for-picker';

afterEach(() => {
	cleanup();
	window.localStorage.clear();
	vi.clearAllMocks();
});

describe('useResolvedWorkspaceTenantId follows the live selection', () => {
	test('a selection made in another tab moves the resolved tenant without a remount', async () => {
		mocks.pickerGet.mockResolvedValue({
			tenants: [
				{ id: 'tenant-a', name: 'A', code: 'A', status: 'Active' },
				{ id: 'tenant-b', name: 'B', code: 'B', status: 'Active' },
			],
			activeCount: 2,
			totalCount: 2,
		});
		window.localStorage.setItem(SELECTED_TENANT_STORAGE_KEY, 'tenant-a');
		const queryClient = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});
		const wrapper = ({ children }: { children: ReactNode }) => (
			<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
		);

		const { result } = renderHook(() => useResolvedWorkspaceTenantId(), {
			wrapper,
		});
		await waitFor(() => {
			expect(result.current).toBe('tenant-a');
		});

		act(() => {
			window.localStorage.setItem(SELECTED_TENANT_STORAGE_KEY, 'tenant-b');
			window.dispatchEvent(
				new StorageEvent('storage', { key: SELECTED_TENANT_STORAGE_KEY }),
			);
		});

		await waitFor(() => {
			expect(result.current).toBe('tenant-b');
		});
	});
});
