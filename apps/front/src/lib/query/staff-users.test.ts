import { QueryClient } from '@tanstack/react-query';
import { describe, expect, test, vi } from 'vitest';

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateStaffClient: () => ({}),
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

import {
	buildFindStaffUsersQueryParameters,
	invalidateStaffUsers,
	removeStaffUserDetails,
	staffUsersApi,
	toAssignedStaffRoles,
	toStaffUserDetails,
	toStaffUserRows,
} from '~/lib/query/staff-users';

// eslint-disable-next-line import/first -- must follow the vi.mock call above
import { UserStatusObject } from '@org/client-ts/models/index';
import type {
	GetStaffUserByIdResult,
	GetStaffUserRolesResult,
	StaffUserItem,
} from '@org/client-ts/models/index';

describe('buildFindStaffUsersQueryParameters', () => {
	test('trims supported values and stringifies page size', () => {
		expect(
			buildFindStaffUsersQueryParameters({
				q: ' staff-admin ',
				sortId: ' created_at ',
				sortOrder: 'desc',
				cursor: ' cursor-123 ',
				size: 50,
			}),
		).toEqual({
			q: 'staff-admin',
			sortId: 'created_at',
			sortOrder: 'desc',
			cursor: 'cursor-123',
			limit: '50',
		});
	});

	test('omits blank or invalid values', () => {
		expect(
			buildFindStaffUsersQueryParameters({
				q: '   ',
				sortId: '',
				sortOrder: undefined,
				cursor: ' ',
				size: 0,
			}),
		).toEqual({});
	});
});

describe('buildFindStaffUsersQueryParameters timeZone', () => {
	test('sends the viewer zone and keys the list by it', () => {
		const variables = { timeZone: ' Indian/Antananarivo ' };

		expect(buildFindStaffUsersQueryParameters(variables).timeZone).toBe(
			'Indian/Antananarivo',
		);
		expect(buildFindStaffUsersQueryParameters({ timeZone: ' ' }).timeZone).toBe(
			undefined,
		);
		expect(staffUsersApi.list.getKey(variables)).not.toEqual(
			staffUsersApi.list.getKey({ timeZone: 'America/New_York' }),
		);
	});
});

describe('buildFindStaffUsersQueryParameters access', () => {
	test('forwards the access CSV and omits it when blank', () => {
		expect(
			buildFindStaffUsersQueryParameters({ access: ' full_access ' }).access,
		).toBe('full_access');
		expect(
			buildFindStaffUsersQueryParameters({ access: '' }).access,
		).toBeUndefined();
	});
});

describe('toStaffUserRows', () => {
	test('normalizes API items and skips rows without usable ids', () => {
		const items: StaffUserItem[] = [
			{
				id: 'user-1',
				email: ' alpha@example.com ',
				firstName: ' Alpha ',
				lastName: ' Admin ',
				avatarUrl: ' https://example.com/alpha.png ',
				isFullAccess: true,
				canBeChanged: true,
				roles: ['Staff Owner'],
				status: UserStatusObject.Active,
				openSessions: 2,
				lastSignInAt: new Date('2026-11-10T09:30:00Z'),
				invitedByName: ' Jean Admin ',
				createdAt: new Date('2026-01-15T09:30:00Z'),
			},
			{
				id: '',
				email: 'skip@example.com',
				firstName: 'Skip',
				lastName: 'Me',
			},
			{
				id: 'user-2',
				email: ' beta@example.com ',
				firstName: ' ',
				lastName: null,
				avatarUrl: null,
				isFullAccess: false,
				roles: [],
				status: null,
			},
		];

		expect(toStaffUserRows(items)).toEqual([
			{
				id: 'user-1',
				email: 'alpha@example.com',
				firstName: 'Alpha',
				lastName: 'Admin',
				avatarUrl: 'https://example.com/alpha.png',
				isFullAccess: true,
				canBeChanged: true,
				roles: ['Staff Owner'],
				status: UserStatusObject.Active,
				displayName: 'Alpha Admin',
				openSessions: 2,
				lastSignInAt: new Date('2026-11-10T09:30:00Z'),
				invitedByName: 'Jean Admin',
				createdAt: new Date('2026-01-15T09:30:00Z'),
			},
			{
				id: 'user-2',
				email: 'beta@example.com',
				firstName: null,
				lastName: null,
				avatarUrl: null,
				isFullAccess: false,
				// Closed when the API does not say.
				canBeChanged: false,
				roles: [],
				status: null,
				displayName: 'beta@example.com',
				openSessions: 0,
				lastSignInAt: null,
				invitedByName: null,
				createdAt: null,
			},
		]);
	});

	// shell-r5-F3: a row missing its required `email` (the fallback identity
	// `getDisplayName` reads when no name is set) used to be kept with a
	// `'—'` placeholder a staff admin can't distinguish from real data. It
	// must be dropped instead.
	test('drops a row with a blank/missing email rather than fabricating a placeholder', () => {
		const items: StaffUserItem[] = [
			{
				id: 'user-3',
				email: '   ',
				firstName: 'Nobody',
				lastName: 'Home',
			},
			{
				id: 'user-4',
				email: null,
			},
		];

		expect(toStaffUserRows(items)).toEqual([]);
	});
});

describe('toStaffUserDetails', () => {
	test('normalizes a detail payload and falls back to email for display name', () => {
		const updatedAt = new Date('2026-07-02T08:30:00Z');

		const result = toStaffUserDetails({
			id: 'user-7',
			email: ' owner@publyapp.local ',
			firstName: ' ',
			lastName: null,
			avatarUrl: ' https://example.com/avatar.png ',
			isFullAccess: true,
			canBeChanged: true,
			roles: ['Staff Owner'],
			status: UserStatusObject.Active,
			createdAt: new Date('invalid'),
			updatedAt,
		} as GetStaffUserByIdResult);

		expect(result).toEqual({
			id: 'user-7',
			email: 'owner@publyapp.local',
			firstName: null,
			lastName: null,
			avatarUrl: 'https://example.com/avatar.png',
			isFullAccess: true,
			canBeChanged: true,
			roles: ['Staff Owner'],
			status: UserStatusObject.Active,
			createdAt: null,
			updatedAt,
			displayName: 'owner@publyapp.local',
		});
	});

	test('returns null when the payload has no usable id', () => {
		expect(
			toStaffUserDetails({
				id: ' ',
				email: 'owner@publyapp.local',
			} as GetStaffUserByIdResult),
		).toBeNull();
	});

	// shell-r5-F3: a payload missing its required `email` used to be treated
	// as present-but-blank, letting `displayName` fabricate a `'—'`
	// placeholder. It must be treated the same as "not found" instead.
	test('returns null when the payload has no usable email', () => {
		expect(
			toStaffUserDetails({
				id: 'user-9',
				email: '   ',
			} as GetStaffUserByIdResult),
		).toBeNull();
	});

	test('resolves a root-relative /files/ avatarUrl against the API origin', () => {
		expect(
			toStaffUserDetails({
				id: 'user-8',
				email: 'root-relative@publyapp.local',
				avatarUrl: '/files/uploads/2026/07/avatar.png',
			} as GetStaffUserByIdResult)?.avatarUrl,
		).toBe('https://api.example.test/files/uploads/2026/07/avatar.png');
	});
});

describe('toAssignedStaffRoles', () => {
	test('normalizes assigned roles and skips items without usable ids', () => {
		const result = toAssignedStaffRoles({
			assignedRoles: [
				{
					id: 'role-1',
					name: ' Platform admins ',
					description: ' Full staff access ',
				},
				{
					id: 'role-2',
					name: '   ',
					description: ' ',
				},
				{
					id: '',
					name: 'Skip me',
					description: 'Missing id',
				},
			],
			maxRolesPerUser: 3,
		} as GetStaffUserRolesResult);

		expect(result).toEqual([
			{
				id: 'role-1',
				name: 'Platform admins',
				description: 'Full staff access',
			},
			{
				id: 'role-2',
				name: undefined,
				description: null,
			},
		]);
	});

	test('returns an empty list when the payload is empty', () => {
		expect(toAssignedStaffRoles(undefined)).toEqual([]);
		expect(
			toAssignedStaffRoles({
				assignedRoles: null,
			} as GetStaffUserRolesResult),
		).toEqual([]);
	});
});

describe('staffUsersApi', () => {
	test('keys the list, details and roles leaves under the staff-users family', () => {
		expect(staffUsersApi.list.getKey({ size: 25 })).toEqual([
			'staff',
			'staff-users',
			'list',
			{ size: 25 },
		]);
		expect(staffUsersApi.details.getKey({ userId: 'u1' })).toEqual([
			'staff',
			'staff-users',
			'details',
			{ userId: 'u1' },
		]);
		expect(staffUsersApi.roles.getKey({ userId: 'u1' })).toEqual([
			'staff',
			'staff-users',
			'roles',
			{ userId: 'u1' },
		]);
	});
});

describe('invalidateStaffUsers', () => {
	test('invalidates the shared staff-users scope prefix', () => {
		const invalidateQueries = vi.fn<QueryClient['invalidateQueries']>();

		void invalidateStaffUsers({ invalidateQueries } satisfies Pick<
			QueryClient,
			'invalidateQueries'
		>);

		expect(invalidateQueries).toHaveBeenCalledWith({
			queryKey: ['staff', 'staff-users'],
		});
	});

	test('reads the viewer rights again, as a role change may be their own', () => {
		const invalidateQueries = vi.fn<QueryClient['invalidateQueries']>();

		void invalidateStaffUsers({ invalidateQueries });

		expect(invalidateQueries).toHaveBeenCalledWith({
			queryKey: ['staff', 'permissions'],
		});
	});
});

describe('removeStaffUserDetails', () => {
	test('removes every details and roles entry and keeps the list', () => {
		const queryClient = new QueryClient();
		const listKey = staffUsersApi.list.getKey({ size: 25 });
		const detailsKey = staffUsersApi.details.getKey({ userId: 'u1' });
		const rolesKey = staffUsersApi.roles.getKey({ userId: 'u1' });

		queryClient.setQueryData(listKey, { data: [] });
		queryClient.setQueryData(detailsKey, { id: 'u1' });
		queryClient.setQueryData(rolesKey, { assignedRoles: [] });

		removeStaffUserDetails(queryClient);

		expect(queryClient.getQueryData(listKey)).toEqual({ data: [] });
		expect(queryClient.getQueryData(detailsKey)).toBeUndefined();
		expect(queryClient.getQueryData(rolesKey)).toBeUndefined();
	});
});
