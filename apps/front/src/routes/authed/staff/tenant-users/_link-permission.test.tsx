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

import { useCanLinkTenantUserOrganizations } from './_link-permission';

const wrapper = ({ children }: { children: ReactNode }) => (
	<QueryClientProvider client={new QueryClient()}>
		{children}
	</QueryClientProvider>
);

const can = async (
	payload: Awaited<ReturnType<PermissionsFetcher>>,
): Promise<boolean> => {
	mocks.fetcher.mockResolvedValue(payload);
	const { result } = renderHook(() => useCanLinkTenantUserOrganizations(), {
		wrapper,
	});
	await waitFor(() => expect(mocks.fetcher).toHaveBeenCalled());
	await new Promise((resolve) => setTimeout(resolve, 20));
	return result.current;
};

const RIGHTS = ['staff.users.update_for_tenant', 'staff.tenants.list'];

describe('useCanLinkTenantUserOrganizations', () => {
	test('needs both rights, so the button is not offered without them', async () => {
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
});
