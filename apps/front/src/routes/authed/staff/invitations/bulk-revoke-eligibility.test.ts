import { describe, expect, test } from 'vitest';

import {
	countBulkRevokeSkipped,
	getBulkRevokeEligibleIds,
	getBulkRevokeNothingKey,
} from './bulk-revoke-eligibility';

describe('getBulkRevokeEligibleIds', () => {
	test('keeps only pending invitations', () => {
		expect(
			getBulkRevokeEligibleIds([
				{ id: 'a', status: 'pending', canRevoke: true },
				{ id: 'b', status: 'accepted', canRevoke: true },
				{ id: 'c', status: 'pending', canRevoke: true },
			]),
		).toEqual(['a', 'c']);
	});

	// Statuses arrive as raw backend strings ("Pending"); normalize
	// lowercase-trim exactly like the list's own normalization.
	test('normalizes raw backend status casing and whitespace', () => {
		expect(
			getBulkRevokeEligibleIds([
				{ id: 'a', status: ' Pending ', canRevoke: true },
				{ id: 'b', status: 'ACCEPTED', canRevoke: true },
			]),
		).toEqual(['a']);
	});

	test('treats a missing status as ineligible (never revokes on a guess)', () => {
		expect(
			getBulkRevokeEligibleIds([
				{ id: 'a', status: null, canRevoke: true },
				{ id: 'b', status: undefined, canRevoke: true },
				{ id: 'c', status: '', canRevoke: true },
				{ id: 'd', status: 'pending', canRevoke: true },
			]),
		).toEqual(['d']);
	});
});

describe('what the API says about each invitation', () => {
	test('leaves out an invitation the viewer may not revoke', () => {
		expect(
			getBulkRevokeEligibleIds([
				{ id: 'a', status: 'pending', canRevoke: true },
				{ id: 'b', status: 'pending', canRevoke: false },
			]),
		).toEqual(['a']);
	});

	test('says why nothing can be revoked', () => {
		expect(
			getBulkRevokeNothingKey([
				{ id: 'a', status: 'pending', canRevoke: false },
			]),
		).toBe('invitation-bulk-revoke-none-allowed');
		expect(
			getBulkRevokeNothingKey([
				{ id: 'a', status: 'accepted', canRevoke: true },
			]),
		).toBe('only-pending-invitations-can-be-revoked');
	});

	test('counts each skipped row under its own reason', () => {
		expect(
			countBulkRevokeSkipped([
				{ id: 'a', status: 'pending', canRevoke: true },
				{ id: 'b', status: 'pending', canRevoke: false },
				{ id: 'c', status: 'accepted', canRevoke: false },
			]),
		).toEqual({ notPending: 1, noAccess: 1 });
	});
});
