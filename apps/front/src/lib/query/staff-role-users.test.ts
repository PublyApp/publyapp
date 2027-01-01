import { describe, expect, test, vi } from 'vitest';

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateStaffClient: () => ({}),
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

import {
	buildStaffRoleUsersRequestQuery,
	toStaffRoleAssignedIds,
	toStaffRoleUserRows,
} from '~/lib/query/staff-role-users';

import type { StaffRoleUserItem } from '@org/client-ts/models/index';

describe('toStaffRoleUserRows', () => {
	test('normalizes API items and skips rows without usable ids', () => {
		const items: StaffRoleUserItem[] = [
			{
				id: 'user-1',
				email: 'alpha@example.com',
				firstName: ' Alpha ',
				lastName: ' Admin ',
				avatarUrl: '/files/uploads/alpha.png',
				status: 'Active',
				canBeChanged: false,
			},
			{
				id: '',
				email: 'skip@example.com',
				firstName: 'Skip',
				lastName: 'Me',
				status: 'Suspended',
			},
			{
				id: 'user-2',
				email: null,
				firstName: null,
				lastName: null,
				avatarUrl: null,
				status: null,
			},
		];

		expect(toStaffRoleUserRows(items)).toEqual([
			{
				id: 'user-1',
				email: 'alpha@example.com',
				firstName: 'Alpha',
				lastName: 'Admin',
				avatarUrl: 'https://api.example.test/files/uploads/alpha.png',
				status: 'Active',
				canBeChanged: false,
			},
			{
				id: 'user-2',
				email: '',
				firstName: null,
				lastName: null,
				avatarUrl: null,
				status: null,
				canBeChanged: true,
			},
		]);
	});
});

describe('buildStaffRoleUsersRequestQuery', () => {
	test('trims search and converts zero-based page index to the API page parameter', () => {
		expect(
			buildStaffRoleUsersRequestQuery({
				q: ' alpha ',
				sortId: ' email ',
				sortOrder: 'asc',
				pageIndex: 1,
				size: 50,
			}),
		).toEqual({
			q: 'alpha',
			sortId: 'email',
			sortOrder: 'asc',
			page: '2',
			limit: '50',
		});
	});

	test('drops blank search and falls back to the first page when page index is invalid', () => {
		expect(
			buildStaffRoleUsersRequestQuery({
				q: '   ',
				sortId: 'created_at',
				sortOrder: 'desc',
				pageIndex: -3,
				size: 0,
			}),
		).toEqual({
			sortId: 'created_at',
			sortOrder: 'desc',
			page: '1',
			limit: undefined,
		});
	});
});

describe('toStaffRoleAssignedIds', () => {
	test('keeps only the users who hold the role', () => {
		expect(
			toStaffRoleAssignedIds({
				assignments: [
					{ userId: 'u1', isAssigned: true },
					{ userId: 'u2', isAssigned: false },
				],
			}),
		).toEqual(new Set(['u1']));
		expect(toStaffRoleAssignedIds(undefined)).toEqual(new Set());
	});
});
