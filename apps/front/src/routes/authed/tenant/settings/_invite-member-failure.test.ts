import { describe, expect, test, vi } from 'vitest';

import { showInviteFailure } from './_invite-member-failure';

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: vi.fn<() => Promise<void>>(),
}));

const setup = () => {
	const handlers = {
		setEmailError: vi.fn<(error: { message: string }) => void>(),
		setRolesError: vi.fn<(error: { message: string }) => void>(),
		translateFieldError: () => 'field',
		translateResponseMessage: () => undefined,
		fallback: 'fallback',
		messages: {
			staffAccount: 'This address cannot be invited here.',
			roleGone: 'A role you picked no longer exists.',
			notAllowed: 'You cannot grant one of these roles.',
			tooManyRoles: (max: string) => `At most ${max} roles.`,
		},
	};

	return handlers;
};

describe('showInviteFailure', () => {
	test('a staff account is refused on the e-mail field in plain words', async () => {
		const handlers = setup();

		await showInviteFailure(
			{ status: 400, translationKey: 'user-has-staff-account', detail: 'x' },
			handlers,
		);

		expect(handlers.setEmailError).toHaveBeenCalledWith({
			message: 'This address cannot be invited here.',
		});
	});

	test('a role deleted meanwhile says a role is the problem', async () => {
		const handlers = setup();

		await showInviteFailure(
			{
				status: 422,
				translationKey: 'not-found',
				detail: 'One or more roleIds are invalid for this tenant',
				errors: { 'r-1': ['r-1 is not a valid tenant role id'] },
			},
			handlers,
		);

		expect(handlers.setRolesError).toHaveBeenCalledWith({
			message: 'A role you picked no longer exists.',
		});
	});

	test('a 403 says a role cannot be granted', async () => {
		const handlers = setup();

		await showInviteFailure(
			{ status: 403, translationKey: 'forbidden', detail: 'Forbidden' },
			handlers,
		);

		expect(handlers.setRolesError).toHaveBeenCalledWith({
			message: 'You cannot grant one of these roles.',
		});
	});

	test('too many roles names the limit the server gave', async () => {
		const handlers = setup();

		await showInviteFailure(
			{
				status: 422,
				translationKey: 'too-many-roles-for-invitee',
				detail: 'Cannot assign more than 5 roles',
				errors: { roleIds: ['Cannot assign more than 5 roles'] },
			},
			handlers,
		);

		expect(handlers.setRolesError).toHaveBeenCalledWith({
			message: 'At most 5 roles.',
		});
	});
});
