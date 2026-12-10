/**
 * @vitest-environment jsdom
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, test, vi } from 'vitest';

import type { GetUserAuthDataResult } from '@org/client-ts/models/index';

const mocks = vi.hoisted(() => ({
	userAuthDataGet: vi.fn<() => Promise<object>>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	// Only a session-neutral client is exposed here — no
	// `getOrCreateStaffClient` — so a regression back to the staff-only
	// factory would throw at fetch time instead of silently 401ing.
	getClientManager: () => ({
		getOrCreateSessionClient: () => ({
			auth: { userAuthData: { get: mocks.userAuthDataGet } },
		}),
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

import { currentUserApi, toCurrentUser, useCurrentUserQuery } from './auth';

const renderUseCurrentUser = (
	options?: Parameters<typeof useCurrentUserQuery>[0],
) => {
	const queryClient = new QueryClient();
	const wrapper = ({ children }: { children: ReactNode }) => (
		<QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
	);
	renderHook(() => useCurrentUserQuery(options), { wrapper });
	return queryClient
		.getQueryCache()
		.find({ queryKey: currentUserApi.me.getKey(), exact: true });
};

describe('useCurrentUserQuery', () => {
	test('is session-stable: never refetches on tab focus', () => {
		mocks.userAuthDataGet.mockResolvedValue({ id: 'u' });

		const query = renderUseCurrentUser();

		expect(query?.observers[0]?.options.staleTime).toBe(Infinity);
		expect(query?.observers[0]?.options.refetchOnWindowFocus).toBe(false);
	});

	test('reads through the scope-neutral session client, not a staff-only one (r3-shell-F3)', async () => {
		mocks.userAuthDataGet.mockResolvedValue({
			id: 'tenant-user-1',
			email: 'tenant-user@example.com',
		});

		renderUseCurrentUser();

		await vi.waitFor(() => expect(mocks.userAuthDataGet).toHaveBeenCalled());
	});

	test('sits under the family key that logout and tab-sync invalidate', () => {
		expect(currentUserApi.me.getKey().slice(0, 1)).toEqual(
			currentUserApi.getKey(),
		);
		expect(
			currentUserApi.tenantPermissionKeys.getKey('t1').slice(0, 1),
		).toEqual(currentUserApi.getKey());
	});

	// shell-r6-F2: the auth surface (accept-invitation) reuses this
	// scope-agnostic query where a 401 is expected — it must opt the query
	// out of the central authed-error backstop regardless of pathname.
	test('carries no backstop opt-out by default (authed consumers, e.g. the user menu)', () => {
		mocks.userAuthDataGet.mockResolvedValue({ id: 'u' });

		expect(renderUseCurrentUser()?.meta).toBeUndefined();
	});

	test('sets meta.skipAuthedErrorBackstop when used on the auth surface', () => {
		mocks.userAuthDataGet.mockResolvedValue({ id: 'u' });

		expect(renderUseCurrentUser({ authSurface: true })?.meta).toEqual({
			skipAuthedErrorBackstop: true,
		});
	});
});

describe('toCurrentUser', () => {
	test('normalizes a full auth-data result into a display-ready user', () => {
		expect(
			toCurrentUser({
				id: 'user-1',
				email: '  Jane@Example.com  ',
				firstName: ' Jane ',
				lastName: ' Doe ',
				avatarUrl: 'https://cdn.example.com/jane.png',
			}),
		).toEqual({
			id: 'user-1',
			email: 'Jane@Example.com',
			firstName: 'Jane',
			lastName: 'Doe',
			avatarUrl: 'https://cdn.example.com/jane.png',
			displayName: 'Jane Doe',
			tenantPermissionKeys: [],
		});
	});

	test('carries the effective tenant permission keys through (C3 gating)', () => {
		// The raw generated model allows null holes in the list; a fixture
		// carrying one must survive as a filtered, precise string array.
		const rawKeys = [
			'*',
			null,
			'',
			'tenant.posts.view',
		] as GetUserAuthDataResult['tenantPermissionKeys'];
		expect(
			toCurrentUser({
				id: 'user-perms',
				email: 'perms@example.com',
				firstName: null,
				lastName: null,
				avatarUrl: null,
				tenantPermissionKeys: rawKeys,
			})?.tenantPermissionKeys,
		).toEqual(['*', 'tenant.posts.view']);

		// Absent list (older payload shape) normalises to an empty array.
		expect(
			toCurrentUser({
				id: 'user-noperms',
				email: 'noperms@example.com',
			})?.tenantPermissionKeys,
		).toEqual([]);
	});

	test('returns null when the id is missing (loading/empty state)', () => {
		expect(toCurrentUser(undefined)).toBeNull();
		expect(toCurrentUser(null)).toBeNull();
		expect(toCurrentUser({ email: 'no-id@example.com' })).toBeNull();
	});

	test('resolves a root-relative /files/ avatarUrl against the API origin', () => {
		expect(
			toCurrentUser({
				id: 'user-3',
				email: 'root-relative@example.com',
				firstName: 'Rae',
				lastName: 'Lee',
				avatarUrl: '/files/uploads/2026/07/avatar.png',
			})?.avatarUrl,
		).toBe('https://api.example.test/files/uploads/2026/07/avatar.png');
	});

	test('falls back to a null displayName and avatarUrl when the user has no name or avatar', () => {
		expect(
			toCurrentUser({
				id: 'user-2',
				email: 'no-name@example.com',
				firstName: null,
				lastName: null,
				avatarUrl: null,
			}),
		).toEqual({
			id: 'user-2',
			email: 'no-name@example.com',
			firstName: null,
			lastName: null,
			avatarUrl: null,
			displayName: null,
			tenantPermissionKeys: [],
		});
	});
});
