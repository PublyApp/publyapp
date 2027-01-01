import { describe, expect, test } from 'vitest';

import { buildStaffRoleOptions } from './_staff-role-options';

const roles = [
	{ id: 'a', name: 'Free', description: null, mayGive: true },
	{ id: 'b', name: 'Reserved', description: null, mayGive: false },
	{ id: 'c', name: 'Held', description: null, mayGive: false },
];

const build = (heldRoleIds: string[]) =>
	buildStaffRoleOptions({
		roles,
		selectedRoleIds: [],
		knownRoleNames: new Map(),
		heldRoleIds,
		unavailableReason: 'Not available',
	});

describe('staff role options follow what the viewer may give', () => {
	test('a role the viewer may not give is listed, not choosable, with the reason', () => {
		const [free, reserved] = build([]);

		expect(free?.isDisabled).toBeUndefined();
		expect(reserved).toMatchObject({
			value: 'b',
			isDisabled: true,
			description: 'Not available',
		});
	});

	test('a role the person already has stays choosable', () => {
		const held = build(['c']).find((option) => option.value === 'c');

		expect(held?.isDisabled).toBeUndefined();
	});

	test('a role with no answer from the API is not locked', () => {
		const [option] = buildStaffRoleOptions({
			roles: [{ id: 'z', name: 'Z', description: null }],
			selectedRoleIds: [],
			knownRoleNames: new Map(),
		});

		expect(option?.isDisabled).toBeUndefined();
	});
});
