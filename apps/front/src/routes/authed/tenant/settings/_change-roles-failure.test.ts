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

const t = (key: string, options?: Record<string, string>) =>
	options?.max === undefined ? key : `${key} ${options.max}`;

const refusal = (
	status: number,
	translationKey: string,
	errors?: Record<string, string[]>,
) => ({ status, translationKey, detail: 'x', errors });

describe('showChangeRolesFailure', () => {
	test.each([
		[refusal(422, 'not-found', { 'r-1': ['bad'] }), 'member-roles-gone'],
		[refusal(404, 'not-found'), 'member-roles-not-member'],
		[refusal(403, 'forbidden'), 'member-roles-forbidden'],
		[
			refusal(422, 'max-roles-per-user-exceeded', {
				roleIds: ['Cannot assign more than 5 roles'],
			}),
			'member-roles-limit 5',
		],
		[
			refusal(422, 'max-roles-per-user-exceeded', { roleIds: ['too many'] }),
			'member-roles-limit-unknown',
		],
		[refusal(409, 'cannot-remove-last-admin'), 'member-roles-last-owner'],
	])('%# says its cause', (error, expected) => {
		mocks.toastError.mockClear();

		showChangeRolesFailure(error, t);

		expect(mocks.toastError).toHaveBeenCalledWith(expected);
	});

	test('leaves every other refusal to the shared toast', () => {
		mocks.toastError.mockClear();

		showChangeRolesFailure(refusal(409, 'member-roles-changed'), t);
		showChangeRolesFailure(new Error('network'), t);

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
