import { describe, expect, test } from 'vitest';
import en from '~/i18n/locales/en';
import fr from '~/i18n/locales/fr';

import { TenantUserStatusObject } from '@org/client-ts/models/index';

import {
	formatGlobalTenantUserStatusLabel,
	formatTenantUserStatusLabel,
	tenantUserStatusTone,
} from './tenant-user-status';

const enCommon: Record<string, string> = en.common;
const frCommon: Record<string, string> = fr.common;
const identityT = (key: string): string => key;

/** Deliberate tone per tenant-user status; a neutral fallback here would be a
 * bug (the global suspension is a danger state too). */
const EXPECTED_TONE = {
	Active: 'success',
	Suspended: 'danger',
	GloballySuspended: 'danger',
} as const;

describe('tenant user status presentation', () => {
	test.each(Object.values(TenantUserStatusObject))(
		'%s has a label in en and fr and a tone',
		(status) => {
			const labelKey = formatTenantUserStatusLabel(status, identityT);
			expect(enCommon[labelKey]).toBeTruthy();
			expect(frCommon[labelKey]).toBeTruthy();
			expect(tenantUserStatusTone(status)).toBe(EXPECTED_TONE[status]);
		},
	);

	test('missing and unknown values fall back to the neutral tone', () => {
		for (const status of [null, '', 'mystery']) {
			expect(tenantUserStatusTone(status)).toBe('neutral');
		}
	});

	test('accepts the three wire spellings of every member', () => {
		expect(formatTenantUserStatusLabel('GloballySuspended', identityT)).toBe(
			'status-globally-suspended',
		);
		expect(formatTenantUserStatusLabel('globally_suspended', identityT)).toBe(
			'status-globally-suspended',
		);
		expect(formatTenantUserStatusLabel('globally-suspended', identityT)).toBe(
			'status-globally-suspended',
		);
	});

	test('keeps the global header fallbacks unchanged', () => {
		expect(formatGlobalTenantUserStatusLabel('Active', identityT)).toBe(
			'status-active',
		);
		expect(formatGlobalTenantUserStatusLabel(null, identityT)).toBe(
			'status-unknown',
		);
		expect(formatGlobalTenantUserStatusLabel('mystery', identityT)).toBe(
			'status-unknown',
		);
	});
});
