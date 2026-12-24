import { describe, expect, test } from 'vitest';
import en from '~/i18n/locales/en';
import fr from '~/i18n/locales/fr';

import { UserStatusObject } from '@org/client-ts/models/index';

import {
	formatStaffStatusLabel,
	formatStaffUserListStatusLabel,
	staffUserStatusTone,
} from './staff-user-status';

const enCommon: Record<string, string> = en.common;
const frCommon: Record<string, string> = fr.common;
const identityT = (key: string): string => key;

const resolveCommonKey = (labelKey: string): string =>
	labelKey.replace(/^common:/, '');

/** Deliberate tone per staff-user status; a neutral fallback here would be a
 * bug. */
const EXPECTED_TONE = {
	Suspended: 'danger',
	Active: 'success',
} as const;

describe('staff user status presentation', () => {
	test.each(Object.values(UserStatusObject))(
		'%s has a label in en and fr and a tone',
		(status) => {
			const labelKey = resolveCommonKey(
				formatStaffStatusLabel(status, identityT),
			);
			expect(enCommon[labelKey]).toBeTruthy();
			expect(frCommon[labelKey]).toBeTruthy();
			expect(staffUserStatusTone(status)).toBe(EXPECTED_TONE[status]);
		},
	);

	test('missing and unknown values fall back to the neutral tone', () => {
		for (const status of [null, '', 'mystery']) {
			expect(staffUserStatusTone(status)).toBe('neutral');
		}
	});

	test('keeps the staff list filter copy separate and localised', () => {
		for (const status of Object.values(UserStatusObject)) {
			const key = resolveCommonKey(
				formatStaffUserListStatusLabel(status, identityT),
			);
			expect(enCommon[key]).toBeTruthy();
			expect(frCommon[key]).toBeTruthy();
		}
	});

	test('falls back to status-unknown for missing and unknown values', () => {
		expect(formatStaffStatusLabel(null, identityT)).toBe(
			'common:status-unknown',
		);
		expect(formatStaffStatusLabel('mystery', identityT)).toBe(
			'common:status-unknown',
		);
	});
});
