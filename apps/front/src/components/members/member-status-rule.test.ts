import { describe, expect, it } from 'vitest';

import {
	getMembershipActionLabel,
	getNormalizedTenantUserStatus,
} from './member-status-rule';

describe('getNormalizedTenantUserStatus', () => {
	it('trims and lowercases a status value', () => {
		expect(getNormalizedTenantUserStatus('  ACTIVE ')).toBe('active');
	});

	it('returns an empty string for nullish values', () => {
		expect(getNormalizedTenantUserStatus(null)).toBe('');
		expect(getNormalizedTenantUserStatus(undefined)).toBe('');
	});
});

describe('getMembershipActionLabel', () => {
	it('maps active to suspend and suspended to reactivate', () => {
		expect(getMembershipActionLabel('active')).toBe('suspend');
		expect(getMembershipActionLabel('suspended')).toBe('reactivate');
	});

	it('returns null for ambiguous statuses', () => {
		expect(getMembershipActionLabel('globally_suspended')).toBe(null);
		expect(getMembershipActionLabel('')).toBe(null);
	});
});
