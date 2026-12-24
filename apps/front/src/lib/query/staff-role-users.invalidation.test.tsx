/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { StubApiClient } from '~/test-helpers/stub-api-client';

import type {
	BulkStaffRoleUserUnassignActionResult,
	UnassignStaffRoleUsersBody,
} from '@org/client-ts/models/index';
import { scopedKey } from '@org/shared-ts/lib/query/create-hooks';

const mocks = vi.hoisted(() => ({
	unassignPost:
		vi.fn<
			(
				body: UnassignStaffRoleUsersBody,
			) => Promise<BulkStaffRoleUserUnassignActionResult>
		>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateStaffClient: () =>
			({
				staff: {
					roles: {
						byRoleId: () => ({
							users: { unassign: { post: mocks.unassignPost } },
						}),
					},
				},
			}) satisfies StubApiClient,
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

import { useBulkUnassignStaffRoleUsersMutation } from './staff-role-users';
import { STAFF_ROLES_QUERY_KEY } from './staff-roles';
import { STAFF_USERS_QUERY_KEY } from './staff-users';

const ROLE_USERS_KEY = scopedKey('staff', ['staff-roles', 'users']);
const ROLES_KEY = scopedKey('staff', STAFF_ROLES_QUERY_KEY);
const USERS_KEY = scopedKey('staff', STAFF_USERS_QUERY_KEY);

const renderUnassign = () => {
	const queryClient = new QueryClient({
		defaultOptions: { mutations: { retry: false } },
	});
	const invalidate = vi
		.spyOn(queryClient, 'invalidateQueries')
		.mockResolvedValue(undefined);
	const wrapper = ({ children }: { children: ReactNode }) =>
		createElement(QueryClientProvider, { client: queryClient }, children);
	const { result } = renderHook(() => useBulkUnassignStaffRoleUsersMutation(), {
		wrapper,
	});
	return { result, invalidate };
};

beforeEach(() => {
	mocks.unassignPost.mockReset();
	mocks.unassignPost.mockResolvedValue({});
});

describe('useBulkUnassignStaffRoleUsersMutation invalidation coherence', () => {
	test('refreshes the role members, the roles member counts and the users role pills', async () => {
		const { result, invalidate } = renderUnassign();

		await result.current.mutateAsync({
			roleId: 'role-1',
			userIds: ['user-1', 'user-2'],
		});

		await waitFor(() =>
			expect(invalidate).toHaveBeenCalledWith({ queryKey: USERS_KEY }),
		);
		const keys = invalidate.mock.calls.map(([filters]) => filters?.queryKey);
		expect(keys).toContainEqual(ROLE_USERS_KEY);
		expect(keys).toContainEqual(ROLES_KEY);
		expect(keys).toContainEqual(USERS_KEY);
	});
});
