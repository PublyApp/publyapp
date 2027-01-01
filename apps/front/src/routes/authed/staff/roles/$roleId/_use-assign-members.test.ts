/**
 * @vitest-environment jsdom
 */
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ holds: true }));

vi.mock('./_assign-permission', () => ({
	useCanAssignStaffRoleMembers: () => mocks.holds,
}));

vi.mock('~/components/add-panel/use-add-people-flow', () => ({
	useAddPeopleFlow: ({ canAssign }: { canAssign: boolean }) => ({ canAssign }),
}));

import { useAssignMembers } from './_use-assign-members';

const assign = (mayGive: boolean) =>
	renderHook(() =>
		useAssignMembers({
			isFlagOn: true,
			mayGive,
			onOpenChange: () => undefined,
		}),
	).result.current.canAssign;

describe('adding people to a staff role', () => {
	beforeEach(() => {
		mocks.holds = true;
	});

	test('is offered to a viewer who holds the permissions and may give the role', () => {
		expect(assign(true)).toBe(true);
	});

	test('is not offered for a role the API says the viewer may not give', () => {
		expect(assign(false)).toBe(false);
	});

	test('is not offered to a viewer without the permissions', () => {
		mocks.holds = false;

		expect(assign(true)).toBe(false);
	});
});
