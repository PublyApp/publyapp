/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import type { ApiClient } from '@org/client-ts/apiClient';
import type { GetUserTenantsForPickerResponse } from '@org/client-ts/models/index';

const mocks = vi.hoisted(() => ({
	pickerGet: vi.fn<ApiClient['auth']['tenantsForPicker']['get']>(),
	projectsGet: vi.fn<ApiClient['projects']['get']>(),
	clientFor: vi.fn<(tenantId: string | null | undefined) => void>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateTenantScopeClient: () => ({
			auth: { tenantsForPicker: { get: mocks.pickerGet } },
		}),
		getOrCreateClient: (tenantId: string | null | undefined) => {
			mocks.clientFor(tenantId);
			return { projects: { get: mocks.projectsGet } };
		},
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

import { useSelectedTenantId } from '~/lib/hooks/use-selected-tenant-id';
import {
	clearSelectedTenantId,
	readSelectedTenantId,
	SELECTED_TENANT_STORAGE_KEY,
	SIGN_OUT_MARK_STORAGE_KEY,
	writeSelectedTenantId,
} from '~/lib/session/selected-tenant-storage';

import { useTenantProjectsQuery } from './tenant-projects';
import {
	tenantsForPickerApi,
	useResolvedWorkspaceTenantId,
} from './tenants-for-picker';

afterEach(() => {
	cleanup();
	window.localStorage.clear();
	window.sessionStorage.clear();
	vi.clearAllMocks();
});

const twoTenants = (): GetUserTenantsForPickerResponse => ({
	tenants: [
		{ id: 'tenant-a', name: 'A', code: 'A', status: 'Active' },
		{ id: 'tenant-b', name: 'B', code: 'B', status: 'Active' },
	],
	activeCount: 2,
	totalCount: 2,
});

const setup = () => {
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	});
	const wrapper = ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
	);
	return { queryClient, wrapper };
};

describe('the tab keeps its own organisation', () => {
	test('a choice made in another tab changes nothing here', async () => {
		mocks.pickerGet.mockResolvedValue(twoTenants());
		window.sessionStorage.setItem(SELECTED_TENANT_STORAGE_KEY, 'tenant-a');
		const { wrapper } = setup();
		const { result } = renderHook(() => useResolvedWorkspaceTenantId(), {
			wrapper,
		});
		await waitFor(() => {
			expect(result.current).toBe('tenant-a');
		});

		act(() => {
			// What another tab does: the shared default and a `storage` event.
			window.localStorage.setItem(SELECTED_TENANT_STORAGE_KEY, 'tenant-b');
			window.dispatchEvent(
				new StorageEvent('storage', { key: SELECTED_TENANT_STORAGE_KEY }),
			);
		});

		expect(result.current).toBe('tenant-a');
	});

	test('a pick in this tab moves it and becomes the default of new tabs', async () => {
		mocks.pickerGet.mockResolvedValue(twoTenants());
		const { queryClient, wrapper } = setup();
		const { result } = renderHook(
			() => ({
				id: useResolvedWorkspaceTenantId(),
				select: useSelectedTenantId()[1],
			}),
			{ wrapper },
		);
		await waitFor(() => {
			expect(
				queryClient.getQueryData(tenantsForPickerApi.list.getKey()),
			).toBeDefined();
		});
		expect(result.current.id).toBeNull();

		act(() => {
			result.current.select('tenant-b');
		});

		await waitFor(() => {
			expect(result.current.id).toBe('tenant-b');
		});
		expect(window.localStorage.getItem(SELECTED_TENANT_STORAGE_KEY)).toBe(
			'tenant-b',
		);
		expect(window.sessionStorage.getItem(SELECTED_TENANT_STORAGE_KEY)).toBe(
			'tenant-b',
		);
	});

	test('a new tab, with nothing of its own, takes the last choice', async () => {
		mocks.pickerGet.mockResolvedValue(twoTenants());
		window.localStorage.setItem(SELECTED_TENANT_STORAGE_KEY, 'tenant-b');
		const { wrapper } = setup();
		const { result } = renderHook(() => useResolvedWorkspaceTenantId(), {
			wrapper,
		});
		await waitFor(() => {
			expect(result.current).toBe('tenant-b');
		});
	});

	test('sign-out clears the tab and the shared default', () => {
		window.localStorage.setItem(SELECTED_TENANT_STORAGE_KEY, 'tenant-b');
		window.sessionStorage.setItem(SELECTED_TENANT_STORAGE_KEY, 'tenant-a');

		clearSelectedTenantId();

		expect(readSelectedTenantId()).toBeNull();
		expect(window.localStorage.getItem(SELECTED_TENANT_STORAGE_KEY)).toBeNull();
		expect(
			window.sessionStorage.getItem(SELECTED_TENANT_STORAGE_KEY),
		).toBeNull();
		expect(
			window.localStorage.getItem(SIGN_OUT_MARK_STORAGE_KEY),
		).not.toBeNull();
	});

	test('a tab that heard nothing of a sign-out done elsewhere ignores its old value', () => {
		writeSelectedTenantId('tenant-a');
		expect(readSelectedTenantId()).toBe('tenant-a');

		// What another tab's sign-out leaves behind: no shared choice, a new
		// mark. This tab's sessionStorage is untouched (no message reached it).
		window.localStorage.removeItem(SELECTED_TENANT_STORAGE_KEY);
		window.localStorage.setItem(SIGN_OUT_MARK_STORAGE_KEY, 'mark-after');

		expect(readSelectedTenantId()).toBeNull();
	});

	test('a choice made after the sign-out is read again', () => {
		writeSelectedTenantId('tenant-a');
		window.localStorage.removeItem(SELECTED_TENANT_STORAGE_KEY);
		window.localStorage.setItem(SIGN_OUT_MARK_STORAGE_KEY, 'mark-after');
		expect(readSelectedTenantId()).toBeNull();

		writeSelectedTenantId('tenant-b');

		expect(readSelectedTenantId()).toBe('tenant-b');
	});
});

describe('the organisation never goes empty', () => {
	test('a failed background refresh of the picker keeps the organisation', async () => {
		mocks.pickerGet.mockResolvedValue(twoTenants());
		window.sessionStorage.setItem(SELECTED_TENANT_STORAGE_KEY, 'tenant-a');
		const { queryClient, wrapper } = setup();
		const { result } = renderHook(() => useResolvedWorkspaceTenantId(), {
			wrapper,
		});
		await waitFor(() => {
			expect(result.current).toBe('tenant-a');
		});

		mocks.pickerGet.mockRejectedValue(new Error('network down'));
		await act(async () => {
			await queryClient
				.refetchQueries({ queryKey: tenantsForPickerApi.list.getKey() })
				.catch(() => undefined);
		});

		expect(
			queryClient.getQueryState(tenantsForPickerApi.list.getKey())?.status,
		).toBe('error');
		expect(result.current).toBe('tenant-a');
	});

	test('an unresolved organisation makes no request and shows no error', () => {
		const { wrapper } = setup();
		const { result } = renderHook(
			() => useTenantProjectsQuery({ tenantId: null }),
			{ wrapper },
		);

		expect(mocks.clientFor).not.toHaveBeenCalled();
		expect(mocks.projectsGet).not.toHaveBeenCalled();
		expect(result.current.isError).toBe(false);
		expect(result.current.error).toBeNull();
	});
});
