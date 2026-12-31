import { describe, expect, test } from 'vitest';
import {
	FULL_ACCESS_VIEWER,
	LIMITED_VIEWER,
	READ_ONLY_VIEWER,
} from '~/__tests__/support/staff-viewer';

import { STAFF_USER_PERMISSION, toStaffRights } from './use-staff-rights';

const STANDARD = { isFullAccess: false };
const FULL = { isFullAccess: true };

describe('staff rights: « may I do this to this row? »', () => {
	test('a full-access viewer may act on every row', () => {
		const rights = toStaffRights(FULL_ACCESS_VIEWER);

		expect(rights.can(STAFF_USER_PERMISSION.suspend, FULL)).toBe(true);
		expect(rights.can(STAFF_USER_PERMISSION.updateEmail, STANDARD)).toBe(true);
	});

	test('a viewer without full access never acts on a full-access row', () => {
		const rights = toStaffRights(LIMITED_VIEWER);

		expect(rights.can(STAFF_USER_PERMISSION.suspend, STANDARD)).toBe(true);
		expect(rights.can(STAFF_USER_PERMISSION.suspend, FULL)).toBe(false);
		expect(rights.can(STAFF_USER_PERMISSION.updateEmail, FULL)).toBe(false);
	});

	test('a viewer who only reads is offered no action', () => {
		const rights = toStaffRights(READ_ONLY_VIEWER);

		for (const key of Object.values(STAFF_USER_PERMISSION)) {
			expect(rights.can(key, STANDARD)).toBe(false);
			expect(rights.can(key)).toBe(false);
		}
	});

	test('nothing is offered while the rights load', () => {
		const rights = toStaffRights(undefined);

		expect(rights.can(STAFF_USER_PERMISSION.suspend, STANDARD)).toBe(false);
	});
});
