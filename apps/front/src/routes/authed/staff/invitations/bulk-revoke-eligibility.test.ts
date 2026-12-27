import { describe, expect, test } from 'vitest';

import { getBulkRevokeEligibleIds } from './bulk-revoke-eligibility';

describe('getBulkRevokeEligibleIds', () => {
	test('keeps only pending invitations', () => {
		expect(
			getBulkRevokeEligibleIds([
				{ id: 'a', status: 'pending' },
				{ id: 'b', status: 'accepted' },
				{ id: 'c', status: 'pending' },
			]),
		).toEqual(['a', 'c']);
	});

	// Statuses arrive as raw backend strings ("Pending"); normalize
	// lowercase-trim exactly like the list's own normalization.
	test('normalizes raw backend status casing and whitespace', () => {
		expect(
			getBulkRevokeEligibleIds([
				{ id: 'a', status: ' Pending ' },
				{ id: 'b', status: 'ACCEPTED' },
			]),
		).toEqual(['a']);
	});

	test('treats a missing status as ineligible (never revokes on a guess)', () => {
		expect(
			getBulkRevokeEligibleIds([
				{ id: 'a', status: null },
				{ id: 'b', status: undefined },
				{ id: 'c', status: '' },
				{ id: 'd', status: 'pending' },
			]),
		).toEqual(['d']);
	});
});
