import { describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	toastError: vi.fn<(message: string) => void>(),
}));

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	toastLocalMutationResult: { error: mocks.toastError },
}));

// eslint-disable-next-line import/first -- must follow the vi.mock call above
import {
	isRolesChangedMeanwhile,
	showChangeRolesFailure,
} from './_change-roles-failure';

const messages = {
	roleGone: 'role gone',
	notMember: 'not a member',
	notAllowed: 'not allowed',
	tooManyRoles: (max: string) => `at most ${max}`,
	tooManyRolesUnknown: 'too many',
	lastOwner: 'last owner',
};

const refusal = (
	status: number,
	translationKey: string,
	errors?: Record<string, string[]>,
) => ({ status, translationKey, detail: 'x', errors });

describe('showChangeRolesFailure', () => {
	test.each([
		[refusal(422, 'not-found', { 'r-1': ['bad'] }), 'role gone'],
		[refusal(404, 'not-found'), 'not a member'],
		[refusal(403, 'forbidden'), 'not allowed'],
		[
			refusal(422, 'max-roles-per-user-exceeded', {
				roleIds: ['Cannot assign more than 5 roles'],
			}),
			'at most 5',
		],
		[
			refusal(422, 'max-roles-per-user-exceeded', { roleIds: ['too many'] }),
			'too many',
		],
		[refusal(409, 'cannot-remove-last-admin'), 'last owner'],
	])('%# says its cause', (error, expected) => {
		mocks.toastError.mockClear();

		showChangeRolesFailure(error, messages);

		expect(mocks.toastError).toHaveBeenCalledWith(expected);
	});

	test('leaves every other refusal to the shared toast', () => {
		mocks.toastError.mockClear();

		showChangeRolesFailure(refusal(409, 'member-roles-changed'), messages);
		showChangeRolesFailure(new Error('network'), messages);

		expect(mocks.toastError).not.toHaveBeenCalled();
	});
});

describe('isRolesChangedMeanwhile', () => {
	test('is true only for the stale-roles refusal', () => {
		expect(isRolesChangedMeanwhile(refusal(409, 'member-roles-changed'))).toBe(
			true,
		);
		expect(
			isRolesChangedMeanwhile(refusal(409, 'cannot-remove-last-admin')),
		).toBe(false);
		expect(isRolesChangedMeanwhile(new Error('x'))).toBe(false);
	});
});
