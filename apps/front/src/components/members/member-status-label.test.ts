import { describe, expect, test } from 'vitest';

import { formatTenantUserStatusLabel } from './member-status-label';

const identityT = (key: string): string =>
	({
		'status-active': 'Active',
		'status-suspended': 'Suspended',
		'status-globally-suspended': 'Globally suspended',
		'status-unknown': 'Unknown',
	})[key] ?? key;

describe('tenant user status label mapping', () => {
	test('maps the three real tenant-user statuses honestly', () => {
		expect(formatTenantUserStatusLabel('Active', identityT)).toBe('Active');
		expect(formatTenantUserStatusLabel('Suspended', identityT)).toBe(
			'Suspended',
		);
		expect(formatTenantUserStatusLabel('GloballySuspended', identityT)).toBe(
			'Globally suspended',
		);
	});
});
