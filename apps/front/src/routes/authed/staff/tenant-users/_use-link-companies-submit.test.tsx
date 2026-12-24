/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { scopedKey } from '@org/shared-ts/lib/query/create-hooks';

type LinkResult = {
	succeededCount?: number;
	failedCount?: number;
	failedItems?: Array<{
		tenantId: string;
		errorEscaped: string;
		translationKey?: string;
		limit?: number;
		tenantName?: string;
	}>;
};

const mocks = vi.hoisted(() => ({
	linkMutateAsync:
		vi.fn<
			(input: { userId: string; tenantIds: string[] }) => Promise<LinkResult>
		>(),
	invalidateParentScope: vi.fn<(client: unknown) => Promise<void>>(),
	displayFailure: vi.fn<(error: unknown, fallback?: string) => Promise<void>>(),
	toastSuccess: vi.fn<(message: string) => void>(),
	toastError: vi.fn<(message: string, description?: string) => void>(),
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: mocks.displayFailure,
	toastLocalMutationResult: {
		success: mocks.toastSuccess,
		error: mocks.toastError,
		default: vi.fn<(message: string) => void>(),
		info: vi.fn<(message: string) => void>(),
		warning: vi.fn<(message: string) => void>(),
	},
}));

vi.mock('~/lib/query/staff-global-tenant-users', async (importOriginal) => {
	const actual =
		await importOriginal<
			typeof import('~/lib/query/staff-global-tenant-users')
		>();
	return {
		...actual,
		useLinkGlobalTenantUserCompaniesMutation: () => ({
			mutateAsync: mocks.linkMutateAsync,
			isPending: false,
		}),
	};
});

vi.mock('~/lib/query/staff-tenants', async (importOriginal) => {
	const actual =
		await importOriginal<typeof import('~/lib/query/staff-tenants')>();
	return {
		...actual,
		invalidateAllStaffTenantScopes: mocks.invalidateParentScope,
	};
});

import { GLOBAL_TENANT_USERS_QUERY_KEY } from '~/lib/query/staff-global-tenant-users';

import { useLinkCompaniesSubmit } from './_use-link-companies-submit';

const renderSubmit = (close: () => void) => {
	const queryClient = new QueryClient({
		defaultOptions: { mutations: { retry: false } },
	});
	const invalidate = vi
		.spyOn(queryClient, 'invalidateQueries')
		.mockResolvedValue(undefined);
	const wrapper = ({ children }: { children: ReactNode }) =>
		createElement(QueryClientProvider, { client: queryClient }, children);
	const { result } = renderHook(
		() =>
			useLinkCompaniesSubmit({
				userId: 'user-1',
				selectedTenantIds: new Set(['tenant-1', 'tenant-2']),
				close,
			}),
		{ wrapper },
	);
	return { result, invalidate };
};

beforeEach(() => {
	vi.clearAllMocks();
	mocks.invalidateParentScope.mockResolvedValue(undefined);
});

describe('useLinkCompaniesSubmit', () => {
	test('refreshes the global users family AND the organisation scope the link changed', async () => {
		mocks.linkMutateAsync.mockResolvedValue({
			succeededCount: 2,
			failedCount: 0,
		});
		const close = vi.fn<() => void>();
		const { result, invalidate } = renderSubmit(close);

		await result.current.submit();

		await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
		const keys =
			invalidate.mock.calls.map(([filters]) => filters?.queryKey) ?? [];
		expect(keys).toContainEqual(
			scopedKey('staff', GLOBAL_TENANT_USERS_QUERY_KEY),
		);
		// The organisation detail counters and members list live under
		// ['staff','staff-tenants']: a link changes both, so the parent scope
		// must be invalidated too.
		expect(mocks.invalidateParentScope).toHaveBeenCalledTimes(1);
		expect(mocks.invalidateParentScope).toHaveBeenCalledWith(expect.anything());
	});

	test('shows the reason of a full organisation next to the partial-success sentence', async () => {
		mocks.linkMutateAsync.mockResolvedValue({
			succeededCount: 1,
			failedCount: 1,
			failedItems: [
				{
					tenantId: 'tenant-2',
					errorEscaped: 'Limit of 5 people reached',
					translationKey: 'tenant-seat-limit-reached',
					limit: 5,
					tenantName: 'Acme',
				},
			],
		});
		const { result } = renderSubmit(vi.fn<() => void>());

		await result.current.submit();

		await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1));
		// The sentence stays short; each full organisation is a line of the description.
		expect(mocks.toastError.mock.calls[0]?.[1]).toBe(
			'Acme: tenant-seat-limit-reached',
		);
	});
});
