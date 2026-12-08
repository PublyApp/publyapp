import { describe, expect, test } from 'vitest';

import { formatTenantUserAccessLabel } from './member-access-label';

const identityT = (key: string): string =>
	({ 'full-access': 'Full access', 'standard-access': 'No full access' })[
		key
	] ?? key;

describe('formatTenantUserAccessLabel', () => {
	test('formats access labels through i18n', () => {
		expect(formatTenantUserAccessLabel(true, identityT)).toBe('Full access');
		expect(formatTenantUserAccessLabel(false, identityT)).toBe(
			'No full access',
		);
	});
});
