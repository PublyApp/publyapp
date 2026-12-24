import { describe, expect, test } from 'vitest';

import {
	formatTenantInvitationStatusLabel,
	normalizeInvitationStatus,
	tenantInvitationStatusTone,
} from './invitation-status';

const identityT = (key: string): string =>
	({ pending: 'Pending', 'status-unknown': 'Unknown' })[key] ?? key;

describe('normalizeInvitationStatus', () => {
	test('normalizes casing and separators of known statuses', () => {
		expect(normalizeInvitationStatus('Pending')).toBe('pending');
		expect(normalizeInvitationStatus('Revoked')).toBe('revoked');
		expect(normalizeInvitationStatus('ACCEPTED')).toBe('accepted');
	});

	test('falls back to unknown for missing or unrecognized values', () => {
		expect(normalizeInvitationStatus(null)).toBe('unknown');
		expect(normalizeInvitationStatus(undefined)).toBe('unknown');
		expect(normalizeInvitationStatus('bogus')).toBe('unknown');
	});
});

describe('formatTenantInvitationStatusLabel', () => {
	test('translates known statuses and the unknown fallback', () => {
		expect(formatTenantInvitationStatusLabel('pending', identityT)).toBe(
			'Pending',
		);
		expect(formatTenantInvitationStatusLabel('unknown', identityT)).toBe(
			'Unknown',
		);
	});
});

describe('tenantInvitationStatusTone', () => {
	test.each([
		['pending', 'warning'],
		['accepted', 'success'],
		['expired', 'danger'],
		['revoked', 'danger'],
		['unknown', 'neutral'],
	] as const)('maps %s to %s', (status, tone) => {
		expect(tenantInvitationStatusTone(status)).toBe(tone);
	});
});
