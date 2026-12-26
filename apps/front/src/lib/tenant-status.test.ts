import { describe, expect, test } from 'vitest';
import en from '~/i18n/locales/en';
import fr from '~/i18n/locales/fr';

import { TenantStatusObject } from '@org/client-ts/models/index';

import {
	formatTenantDashboardStatusLabel,
	formatTenantListStatusLabel,
	formatTenantStatusLabel,
	tenantStatusTone,
} from './tenant-status';

const enCommon: Record<string, string> = en.common;
const frCommon: Record<string, string> = fr.common;
const identityT = (key: string): string => key;

const expectCommonLabel = (labelKey: string): void => {
	expect(enCommon[labelKey]).toBeTruthy();
	expect(frCommon[labelKey]).toBeTruthy();
};

/** Deliberate tone per tenant status; a neutral fallback here would be a bug. */
const EXPECTED_TONE = {
	Pending: 'warning',
	Active: 'success',
	Suspended: 'danger',
} as const;

describe('tenant status presentation', () => {
	test.each(Object.values(TenantStatusObject))(
		'%s has a label in en and fr and a tone on every surface',
		(status) => {
			expectCommonLabel(formatTenantStatusLabel(status, identityT));

			// The dashboard and tenants-list copies are the same status values
			// under their own keys; both must resolve in the two locales.
			expectCommonLabel(formatTenantDashboardStatusLabel(status, identityT));
			expectCommonLabel(formatTenantListStatusLabel(status, identityT));

			expect(tenantStatusTone(status)).toBe(EXPECTED_TONE[status]);
		},
	);

	test.each(Object.values(TenantStatusObject))(
		'%s reads the same word on the list and on the organisation page',
		(status) => {
			expect(formatTenantStatusLabel(status, identityT)).toBe(
				formatTenantListStatusLabel(status, identityT),
			);
		},
	);

	test('missing and unknown values fall back to the neutral tone', () => {
		for (const status of [null, '', 'mystery']) {
			expect(tenantStatusTone(status)).toBe('neutral');
		}
	});

	test('renders a label for the canonical bytes the screens pass', () => {
		expect(formatTenantStatusLabel('Active', identityT)).toBe(
			'list-status-active',
		);
		expect(formatTenantStatusLabel('pending', identityT)).toBe(
			'list-status-pending',
		);
		expect(formatTenantStatusLabel('unknown-token', identityT)).toBe(
			'unknown-token',
		);
	});
});
