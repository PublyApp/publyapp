import { describe, expect, test } from 'vitest';
import {
	FULL_ACCESS_VIEWER,
	LIMITED_VIEWER,
	READ_ONLY_VIEWER,
} from '~/__tests__/support/staff-viewer';

import { STAFF_USER_PERMISSION, toStaffRights } from './use-staff-rights';

const REACHABLE = { canBeChanged: true };
const OUT_OF_REACH = { canBeChanged: false };

describe('staff rights: « may I do this to this row? »', () => {
	test('a viewer holding the key acts on a row the API says can be changed', () => {
		const rights = toStaffRights(FULL_ACCESS_VIEWER);

		expect(rights.can(STAFF_USER_PERMISSION.suspend, REACHABLE)).toBe(true);
		expect(rights.can(STAFF_USER_PERMISSION.updateEmail, REACHABLE)).toBe(true);
	});

	test('a row the API says cannot be changed is never offered', () => {
		const rights = toStaffRights(LIMITED_VIEWER);

		expect(rights.can(STAFF_USER_PERMISSION.suspend, REACHABLE)).toBe(true);
		expect(rights.can(STAFF_USER_PERMISSION.suspend, OUT_OF_REACH)).toBe(false);
		expect(rights.can(STAFF_USER_PERMISSION.updateEmail, OUT_OF_REACH)).toBe(
			false,
		);
	});

	test('a viewer who only reads is offered no action', () => {
		const rights = toStaffRights(READ_ONLY_VIEWER);

		for (const key of Object.values(STAFF_USER_PERMISSION)) {
			expect(rights.can(key, REACHABLE)).toBe(false);
			expect(rights.can(key)).toBe(false);
		}
	});

	test('nothing is offered while the rights load', () => {
		const rights = toStaffRights(undefined);

		expect(rights.can(STAFF_USER_PERMISSION.suspend, REACHABLE)).toBe(false);
	});
});
