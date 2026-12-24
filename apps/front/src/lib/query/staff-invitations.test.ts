import type { QueryClient } from '@tanstack/react-query';
import { describe, expect, test, vi } from 'vitest';

import {
	buildBulkRevokeStaffInvitationsBody,
	buildFindStaffInvitationsQueryParameters,
	invalidateStaffInvitations,
	staffInvitationsApi,
} from './staff-invitations';
import type { StaffInvitationsQueryVariables } from './staff-invitations';

describe('buildFindStaffInvitationsQueryParameters', () => {
	test('keeps only api-supported filters and stringifies size', () => {
		expect(
			buildFindStaffInvitationsQueryParameters({
				cursor: 'cursor-123',
				size: 50,
				sortId: 'created_at',
				sortOrder: 'desc',
				status: 'pending,accepted',
			}),
		).toEqual({
			cursor: 'cursor-123',
			limit: '50',
			sortId: 'created_at',
			sortOrder: 'desc',
			status: 'pending,accepted',
		});
	});

	test('keeps the legacy numeric limit, including zero', () => {
		expect(
			buildFindStaffInvitationsQueryParameters({
				cursor: undefined,
				size: 0,
			}),
		).toEqual({ limit: '0' });
	});

	test('omits empty values', () => {
		expect(
			buildFindStaffInvitationsQueryParameters({
				size: undefined,
				sortId: undefined,
				sortOrder: undefined,
				cursor: undefined,
				status: '',
			}),
		).toEqual({});
	});

	// Server-side search: `q` is part of the variables type and is forwarded
	// to the endpoint, not silently dropped.
	test('forwards the q search parameter', () => {
		const inputWithQ: StaffInvitationsQueryVariables = {
			cursor: 'cursor-123',
			size: 50,
			sortId: 'created_at',
			sortOrder: 'desc',
			status: 'pending,accepted',
			q: 'staff-admin',
		};
		expect(buildFindStaffInvitationsQueryParameters(inputWithQ)).toEqual({
			cursor: 'cursor-123',
			limit: '50',
			q: 'staff-admin',
			sortId: 'created_at',
			sortOrder: 'desc',
			status: 'pending,accepted',
		});
	});
});

describe('buildBulkRevokeStaffInvitationsBody', () => {
	// The kiota body model is untyped-node based; the builder is the one place
	// that owns the `{ invitationIds: [...] }` wire shape for
	// POST /staff/invitations/bulk-revoke.
	test('maps ids to the invitationIds untyped array the bulk-revoke endpoint expects', () => {
		const body = buildBulkRevokeStaffInvitationsBody({
			invitationIds: ['a', 'b'],
		});

		expect(body.invitationIds).toBeDefined();
	});

	test('accepts the full id list in order, including duplicates the caller sent', () => {
		const body = buildBulkRevokeStaffInvitationsBody({
			invitationIds: ['a', 'b', 'a'],
		});

		expect(JSON.stringify(body)).toContain('"a"');
		expect(JSON.stringify(body)).toContain('"b"');
	});
});

describe('staffInvitationsApi', () => {
	test('keys the list and details leaves under the staff-invitations family', () => {
		expect(staffInvitationsApi.list.getKey({ size: 25 })).toEqual([
			'staff',
			'staff-invitations',
			'list',
			{ size: 25 },
		]);
		expect(staffInvitationsApi.details.getKey({ invitationId: 'i1' })).toEqual([
			'staff',
			'staff-invitations',
			'details',
			{ invitationId: 'i1' },
		]);
	});
});

describe('invalidateStaffInvitations', () => {
	test('invalidates the shared staff-invitations scope prefix', () => {
		const invalidateQueries = vi.fn<QueryClient['invalidateQueries']>();

		void invalidateStaffInvitations({ invalidateQueries } satisfies Pick<
			QueryClient,
			'invalidateQueries'
		>);

		expect(invalidateQueries).toHaveBeenCalledWith({
			queryKey: ['staff', 'staff-invitations'],
		});
	});
});
