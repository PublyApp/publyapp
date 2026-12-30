/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, test, vi } from 'vitest';

type PermissionsFetcher =
	(typeof import('~/lib/query/permissions-api'))['staffPermissionsApi']['effective']['fetcher'];

const mocks = vi.hoisted(() => ({ fetcher: vi.fn<PermissionsFetcher>() }));

vi.mock('~/lib/query/permissions-api', async () => {
	const { router } = await import('react-query-kit');
	return {
		staffPermissionsApi: router(['perm-test'], {
			effective: router.query({ fetcher: mocks.fetcher }),
		}),
	};
});

import { useCanAssignTenantRoleMembers } from './_assign-permission';

const wrapper = ({ children }: { children: ReactNode }) => (
	<QueryClientProvider client={new QueryClient()}>
		{children}
	</QueryClientProvider>
);

const can = async (
	payload: Awaited<ReturnType<PermissionsFetcher>>,
	isFullAccessRole = false,
): Promise<boolean> => {
	mocks.fetcher.mockResolvedValue(payload);
	const { result } = renderHook(
		() => useCanAssignTenantRoleMembers(isFullAccessRole),
		{ wrapper },
	);
	await waitFor(() => expect(mocks.fetcher).toHaveBeenCalled());
	// The first render is `false` while pending; wait for the settled value.
	await new Promise((resolve) => setTimeout(resolve, 20));
	return result.current;
};

const RIGHTS = [
	'staff.roles.update_for_tenant',
	'staff.users.update_for_tenant',
	'staff.users.list_for_tenant',
];

describe('useCanAssignTenantRoleMembers', () => {
	test('needs all three rights', async () => {
		expect(await can({ code: 'staff', permissions: RIGHTS })).toBe(true);
		for (const missing of RIGHTS) {
			expect(
				await can({
					code: 'staff',
					permissions: RIGHTS.filter((key) => key !== missing),
				}),
			).toBe(false);
		}
	});

	test('the full-access role is for full-access staff only', async () => {
		expect(await can({ code: 'staff', permissions: RIGHTS }, true)).toBe(false);
		expect(
			await can({ code: 'staff', isAdmin: true, permissions: [] }, true),
		).toBe(true);
	});

	test('a non-staff payload grants nothing', async () => {
		expect(
			await can({ code: 'tenant', isAdmin: true, permissions: RIGHTS }),
		).toBe(false);
	});
});
