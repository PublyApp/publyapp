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

import {
	useCanAssignStaffRoleMembers,
	useCanSeeStaffRoleHolders,
	useCanUnassignStaffRoleMembers,
} from './_assign-permission';

const wrapper = ({ children }: { children: ReactNode }) => (
	<QueryClientProvider client={new QueryClient()}>
		{children}
	</QueryClientProvider>
);

const can = async (
	payload: Awaited<ReturnType<PermissionsFetcher>>,
): Promise<boolean> => {
	mocks.fetcher.mockResolvedValue(payload);
	const { result } = renderHook(() => useCanAssignStaffRoleMembers(), {
		wrapper,
	});
	await waitFor(() => expect(mocks.fetcher).toHaveBeenCalled());
	// The first render is `false` while pending; wait for the settled value.
	await new Promise((resolve) => setTimeout(resolve, 20));
	return result.current;
};

describe('useCanAssignStaffRoleMembers', () => {
	test('needs BOTH role-update and user-list', async () => {
		expect(
			await can({
				code: 'staff',
				permissions: [
					'staff.roles.update_for_staff',
					'staff.users.list_for_staff',
				],
			}),
		).toBe(true);
		expect(
			await can({
				code: 'staff',
				permissions: ['staff.roles.update_for_staff'],
			}),
		).toBe(false);
		expect(
			await can({ code: 'staff', permissions: ['staff.users.list_for_staff'] }),
		).toBe(false);
	});

	test('the holders read is a separate, optional grant', async () => {
		const holders = async (permissions: string[]) => {
			mocks.fetcher.mockResolvedValue({ code: 'staff', permissions });
			const { result } = renderHook(() => useCanSeeStaffRoleHolders(), {
				wrapper,
			});
			await waitFor(() => expect(mocks.fetcher).toHaveBeenCalled());
			await new Promise((resolve) => setTimeout(resolve, 20));
			return result.current;
		};
		expect(await holders(['staff.roles.list_users_for_staff_role'])).toBe(true);
		expect(
			await holders([
				'staff.roles.update_for_staff',
				'staff.users.list_for_staff',
			]),
		).toBe(false);
	});

	test('a full-access account bypasses the per-key check', async () => {
		expect(await can({ code: 'staff', isAdmin: true, permissions: [] })).toBe(
			true,
		);
	});

	test('a non-staff payload grants nothing', async () => {
		expect(
			await can({
				code: 'tenant',
				isAdmin: true,
				permissions: [
					'staff.roles.update_for_staff',
					'staff.users.list_for_staff',
				],
			}),
		).toBe(false);
	});

	test('removing holders needs the update permission and a role the viewer may give', async () => {
		const unassign = async (permissions: string[], mayGive: boolean) => {
			mocks.fetcher.mockResolvedValue({ code: 'staff', permissions });
			const { result } = renderHook(
				() => useCanUnassignStaffRoleMembers(mayGive),
				{ wrapper },
			);
			await waitFor(() => expect(mocks.fetcher).toHaveBeenCalled());
			await new Promise((resolve) => setTimeout(resolve, 20));
			return result.current;
		};
		expect(await unassign(['staff.roles.update_for_staff'], true)).toBe(true);
		expect(await unassign(['staff.roles.update_for_staff'], false)).toBe(false);
		expect(await unassign(['staff.roles.get_for_staff'], true)).toBe(false);
	});
});
