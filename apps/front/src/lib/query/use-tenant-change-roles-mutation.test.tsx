/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, test, vi } from 'vitest';
import type { StubApiClient } from '~/test-helpers/stub-api-client';

const mocks = vi.hoisted(() => ({
	put: vi.fn<(body: unknown) => Promise<void>>(),
	getOrCreateClient: vi.fn<(tenantId: string) => StubApiClient>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({ getOrCreateClient: mocks.getOrCreateClient }),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

// eslint-disable-next-line import/first -- must follow the vi.mock call above
import { tenantPermissionsApi } from './permissions-api';
// eslint-disable-next-line import/first -- must follow the vi.mock call above
import {
	tenantMembersApi,
	useTenantChangeRolesMutation,
} from './tenant-members';
// eslint-disable-next-line import/first -- must follow the vi.mock call above
import { tenantRolesApi } from './tenant-roles';

const ACTOR = 'actor-1';

const save = async (
	actorUserId: string | null,
	savedUserId: string,
	outcome: 'ok' | 'refused' = 'ok',
) => {
	mocks.put.mockReset();
	if (outcome === 'ok') {
		mocks.put.mockResolvedValue(undefined);
	} else {
		mocks.put.mockRejectedValue(new Error('refused'));
	}
	mocks.getOrCreateClient.mockReturnValue({
		users: { byUserId: () => ({ roles: { put: mocks.put } }) },
	});
	const queryClient = new QueryClient();
	const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
	const wrapper = ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
	);
	const { result } = renderHook(
		() => useTenantChangeRolesMutation(actorUserId),
		{
			wrapper,
		},
	);

	await result.current
		.mutateAsync({
			tenantId: 't1',
			userId: savedUserId,
			roleIds: ['r1'],
			expectedRoleIds: ['r0'],
		})
		.catch(() => undefined);
	await waitFor(() => expect(invalidate).toHaveBeenCalled());

	return invalidate.mock.calls.map(([filters]) => filters?.queryKey);
};

describe('useTenantChangeRolesMutation', () => {
	test("another member's save refreshes the roster and the role counts only", async () => {
		const keys = await save(ACTOR, 'user-2');

		expect(keys).toEqual([
			tenantMembersApi.members.getKey(),
			tenantRolesApi.roles.getKey(),
		]);
	});

	test("the actor's own save also refreshes their cached permissions", async () => {
		const keys = await save(ACTOR, ACTOR);

		expect(keys).toContainEqual(tenantPermissionsApi.effective.getKey());
		expect(keys).toContainEqual(tenantMembersApi.members.getKey());
	});

	test('a refused save refreshes too, so the roster shows the real roles', async () => {
		const keys = await save(ACTOR, 'user-2', 'refused');

		expect(keys).toContainEqual(tenantMembersApi.members.getKey());
	});
});
