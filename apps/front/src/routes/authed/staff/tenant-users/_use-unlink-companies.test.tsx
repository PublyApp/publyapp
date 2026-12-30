/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

type UnlinkResult = {
	succeededCount: number;
	failedCount: number;
	failedItems?: { tenantId: string | null; error: string | null }[];
};

const mocks = vi.hoisted(() => ({
	unlink:
		vi.fn<
			(input: { userId: string; tenantIds: string[] }) => Promise<UnlinkResult>
		>(),
	invalidateGlobalUsers: vi.fn<(client: unknown) => Promise<void>>(),
	invalidateParentScope: vi.fn<(client: unknown) => Promise<void>>(),
	toastSuccess: vi.fn<(message: string, description?: string) => void>(),
	toastError: vi.fn<(message: string, description?: string) => void>(),
}));

vi.mock('~/lib/query/staff-global-tenant-users', () => ({
	invalidateGlobalTenantUsers: mocks.invalidateGlobalUsers,
	toGlobalTenantUserBulkUnlinkSummary: (result: UnlinkResult) => ({
		failedItems: [],
		...result,
	}),
	useBulkUnlinkGlobalTenantUserCompaniesMutation: () => ({
		mutateAsync: mocks.unlink,
		isPending: false,
	}),
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: vi.fn<() => Promise<void>>(),
	toastLocalMutationResult: {
		success: mocks.toastSuccess,
		error: mocks.toastError,
	},
}));

vi.mock('~/lib/query/staff-tenants', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-tenants')>();
	return {
		...actual,
		invalidateAllStaffTenantScopes: mocks.invalidateParentScope,
	};
});

import { useUnlinkTenantUserCompanies } from './_use-unlink-companies';

const renderUnlink = () => {
	const queryClient = new QueryClient();
	const wrapper = ({ children }: { children: ReactNode }) =>
		createElement(QueryClientProvider, { client: queryClient }, children);
	const { result } = renderHook(() => useUnlinkTenantUserCompanies('user-1'), {
		wrapper,
	});
	return { result, queryClient };
};

beforeEach(() => {
	vi.clearAllMocks();
	mocks.invalidateGlobalUsers.mockResolvedValue(undefined);
	mocks.invalidateParentScope.mockResolvedValue(undefined);
});

describe('useUnlinkTenantUserCompanies invalidation coherence', () => {
	test('refreshes the global users family AND the organisation scope the unlink changed', async () => {
		mocks.unlink.mockResolvedValue({ succeededCount: 1, failedCount: 0 });
		const { result, queryClient } = renderUnlink();
		const onAnswered = vi.fn<(isAnswered: boolean) => void>();

		await result.current.unlink(['tenant-1'], onAnswered);

		expect(onAnswered).toHaveBeenCalledWith(true);
		expect(mocks.invalidateGlobalUsers).toHaveBeenCalledWith(queryClient);
		// The organisation detail counters and members list live under
		// ['staff','staff-tenants']: an unlink changes both.
		expect(mocks.invalidateParentScope).toHaveBeenCalledTimes(1);
		expect(mocks.invalidateParentScope).toHaveBeenCalledWith(queryClient);
	});

	test('says why a single owner stays when it was refused', async () => {
		mocks.unlink.mockResolvedValue({
			succeededCount: 0,
			failedCount: 1,
			failedItems: [{ tenantId: 'tenant-1', error: 'cannot-act-on-owner' }],
		});
		const { result } = renderUnlink();

		await result.current.unlink(
			['tenant-1'],
			vi.fn<(isAnswered: boolean) => void>(),
		);

		expect(mocks.toastError).toHaveBeenCalledWith(
			expect.any(String),
			'tenant-user-remove-refused-owner',
		);
	});
});
