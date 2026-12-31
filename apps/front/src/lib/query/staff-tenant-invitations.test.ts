import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { StubApiClient } from '~/test-helpers/stub-api-client';

import { InvitationEffectiveStatusObject } from '@org/client-ts/models/index';
import type {
	FindInvitationsForTenantAsStaffResult,
	StaffTenantInvitationListItem,
} from '@org/client-ts/models/index';

import {
	buildFindStaffTenantInvitationsQueryParameters,
	invalidateStaffTenantInvitations,
	isStaffTenantInvitationRevocable,
	staffTenantInvitationsApi,
	toStaffTenantInvitationRows,
} from './staff-tenant-invitations';

const mocks = vi.hoisted(() => ({
	getOrCreateStaffClient: vi.fn<(tenantId?: string) => StubApiClient>(),
}));

vi.mock('~/lib/api-client/client-manager', () => ({
	getClientManager: () => ({
		getOrCreateStaffClient: mocks.getOrCreateStaffClient,
	}),
	resolveApiBaseUrl: () => 'https://api.example.test',
}));

beforeEach(() => {
	vi.clearAllMocks();
});

describe('buildFindStaffTenantInvitationsQueryParameters', () => {
	test('trims supported values and stringifies page size', () => {
		expect(
			buildFindStaffTenantInvitationsQueryParameters({
				q: ' alex ',
				status: ' pending,accepted ',
				sortId: ' expires_at ',
				sortOrder: 'asc',
				cursor: ' invitation-123 ',
				size: 50,
			}),
		).toEqual({
			q: 'alex',
			status: 'pending,accepted',
			sortId: 'expires_at',
			sortOrder: 'asc',
			cursor: 'invitation-123',
			limit: '50',
		});
	});

	test('omits blank or invalid values', () => {
		expect(
			buildFindStaffTenantInvitationsQueryParameters({
				q: '   ',
				status: undefined,
				sortId: '',
				sortOrder: undefined,
				cursor: ' ',
				size: 0,
			}),
		).toEqual({});
	});
});

describe('toStaffTenantInvitationRows', () => {
	test('normalizes invitation rows defensively and skips entries without usable ids', () => {
		const acceptedAt = new Date('2026-07-01T10:00:00Z');
		const createdAt = new Date('2026-06-30T08:00:00Z');
		const expiresAt = new Date('2026-07-07T18:00:00Z');

		const items: StaffTenantInvitationListItem[] = [
			{
				id: 'invite-1',
				email: ' invitee@example.com ',
				status: InvitationEffectiveStatusObject.Pending,
				scope: ' Tenant ',
				roleName: ' Owners ',
				roles: [
					{ id: 'role-1', name: ' Owners ' },
					{ id: 'role-2', name: ' Reviewers ' },
				],
				invitedByName: ' Alex Johnson ',
				acceptedAt,
				createdAt,
				expiresAt,
			},
			{
				id: '',
				email: 'skip@example.com',
				status: InvitationEffectiveStatusObject.Accepted,
			},
		];

		expect(toStaffTenantInvitationRows(items)).toEqual([
			{
				id: 'invite-1',
				email: 'invitee@example.com',
				status: InvitationEffectiveStatusObject.Pending,
				scope: 'Tenant',
				roleName: 'Owners',
				roles: [
					{
						id: 'role-1',
						name: 'Owners',
						isFullAccess: false,
						isDefault: false,
					},
					{
						id: 'role-2',
						name: 'Reviewers',
						isFullAccess: false,
						isDefault: false,
					},
				],
				roleNames: ['Owners', 'Reviewers'],
				invitedByName: 'Alex Johnson',
				acceptedAt,
				createdAt,
				expiresAt,
				canRevoke: null,
				canSend: null,
			},
		]);
	});

	// shell-r5-F3: a row missing a required identity (email/id/invitedByName)
	// used to be kept with a `'—'` placeholder a staff admin can't distinguish
	// from real data. It must be dropped instead — for EACH required field
	// independently, not just "all blank" at once.
	test.each([
		['email', { email: ' ' }],
		['invitedByName', { invitedByName: '' }],
	] satisfies [string, Partial<StaffTenantInvitationListItem>][])(
		'drops a row missing only %s rather than fabricating a placeholder',
		(_label, overrides) => {
			const items: StaffTenantInvitationListItem[] = [
				{
					id: 'invite-2',
					email: 'invitee@example.com',
					status: InvitationEffectiveStatusObject.Pending,
					scope: 'Tenant',
					roleName: 'Owners',
					invitedByName: 'Alex Johnson',
					acceptedAt: null,
					createdAt: null,
					expiresAt: null,
					...overrides,
				},
			];

			expect(toStaffTenantInvitationRows(items)).toEqual([]);
		},
	);

	test('keeps a role-less invite with null roleName', () => {
		expect(
			toStaffTenantInvitationRows([
				{
					id: 'invite-user-no-role',
					email: 'user-no-role@example.com',
					status: InvitationEffectiveStatusObject.Pending,
					scope: ' Tenant ',
					invitedByName: 'Alex Johnson',
					acceptedAt: null,
					createdAt: null,
					expiresAt: null,
				},
			]),
		).toEqual([
			{
				id: 'invite-user-no-role',
				email: 'user-no-role@example.com',
				status: InvitationEffectiveStatusObject.Pending,
				scope: 'Tenant',
				roleName: null,
				roles: [],
				roleNames: [],
				invitedByName: 'Alex Johnson',
				acceptedAt: null,
				createdAt: null,
				expiresAt: null,
				canRevoke: null,
				canSend: null,
			},
		]);
	});

	test('keeps a second role-less invite with null roleName', () => {
		expect(
			toStaffTenantInvitationRows([
				{
					id: 'invite-admin-no-role',
					email: 'admin-no-role@example.com',
					status: InvitationEffectiveStatusObject.Pending,
					scope: ' Tenant ',
					invitedByName: 'Alex Johnson',
					acceptedAt: null,
					createdAt: null,
					expiresAt: null,
				},
			]),
		).toEqual([
			{
				id: 'invite-admin-no-role',
				email: 'admin-no-role@example.com',
				status: InvitationEffectiveStatusObject.Pending,
				scope: 'Tenant',
				roleName: null,
				roles: [],
				roleNames: [],
				acceptedAt: null,
				invitedByName: 'Alex Johnson',
				createdAt: null,
				expiresAt: null,
				canRevoke: null,
				canSend: null,
			},
		]);
	});

	test('keeps role-based invites unchanged', () => {
		expect(
			toStaffTenantInvitationRows([
				{
					id: 'invite-role-based',
					email: 'role-based@example.com',
					status: InvitationEffectiveStatusObject.Accepted,
					scope: 'Tenant',
					roleName: 'Owners',
					invitedByName: 'Alex Johnson',
					acceptedAt: null,
					createdAt: null,
					expiresAt: null,
				},
			]),
		).toEqual([
			{
				id: 'invite-role-based',
				email: 'role-based@example.com',
				status: InvitationEffectiveStatusObject.Accepted,
				scope: 'Tenant',
				roleName: 'Owners',
				roles: [],
				roleNames: [],
				invitedByName: 'Alex Johnson',
				acceptedAt: null,
				createdAt: null,
				expiresAt: null,
				canRevoke: null,
				canSend: null,
			},
		]);
	});

	test('an empty list stays empty (no fabricated rows)', () => {
		expect(toStaffTenantInvitationRows([])).toEqual([]);
		expect(toStaffTenantInvitationRows(null)).toEqual([]);
		expect(toStaffTenantInvitationRows(undefined)).toEqual([]);
	});
});

describe('isStaffTenantInvitationRevocable', () => {
	test('follows the API answer: closed on an explicit no, open when it gave none', () => {
		const status = InvitationEffectiveStatusObject.Pending;

		expect(isStaffTenantInvitationRevocable({ status, canRevoke: false })).toBe(
			false,
		);
		expect(isStaffTenantInvitationRevocable({ status, canRevoke: true })).toBe(
			true,
		);
		expect(isStaffTenantInvitationRevocable({ status, canRevoke: null })).toBe(
			true,
		);
	});

	test('returns true only for pending invitations', () => {
		expect(
			isStaffTenantInvitationRevocable({
				status: InvitationEffectiveStatusObject.Pending,
			}),
		).toBe(true);

		expect(
			isStaffTenantInvitationRevocable({
				status: InvitationEffectiveStatusObject.Accepted,
			}),
		).toBe(false);

		expect(
			isStaffTenantInvitationRevocable({
				status: null,
			}),
		).toBe(false);
	});
});

describe('staffTenantInvitationsApi.list', () => {
	test('keys a cursor page under the staff-tenants invitations root and sends the filters', async () => {
		const get = vi
			.fn<(config: unknown) => Promise<FindInvitationsForTenantAsStaffResult>>()
			.mockResolvedValue({ data: [] });
		const byTenantId = vi.fn<(tenantId: string) => object>(() => ({
			invitations: { get },
		}));
		mocks.getOrCreateStaffClient.mockReturnValue({
			staff: { tenants: { byTenantId } },
		});

		await new QueryClient().query(
			staffTenantInvitationsApi.list.getFetchOptions({
				tenantId: 'tenant-001',
				q: ' alex ',
				status: ' pending,accepted ',
				sortId: ' expires_at ',
				sortOrder: 'asc',
				cursor: ' invitation-123 ',
				size: 50,
			}),
		);

		expect(
			staffTenantInvitationsApi.list.getKey({ tenantId: 'tenant-001' }),
		).toEqual([
			'staff',
			'staff-tenants',
			'invitations',
			'list',
			{ tenantId: 'tenant-001' },
		]);
		expect(byTenantId).toHaveBeenCalledWith('tenant-001');
		expect(get).toHaveBeenCalledWith({
			queryParameters: {
				q: 'alex',
				status: 'pending,accepted',
				sortId: 'expires_at',
				sortOrder: 'asc',
				cursor: 'invitation-123',
				limit: '50',
			},
		});
	});
});

describe('invalidateStaffTenantInvitations', () => {
	test('invalidates the staff-tenants invitations family root', () => {
		const invalidateQueries = vi.fn<QueryClient['invalidateQueries']>();

		void invalidateStaffTenantInvitations({ invalidateQueries } satisfies Pick<
			QueryClient,
			'invalidateQueries'
		>);

		expect(invalidateQueries).toHaveBeenCalledWith({
			queryKey: staffTenantInvitationsApi.getKey(),
		});
	});
});
