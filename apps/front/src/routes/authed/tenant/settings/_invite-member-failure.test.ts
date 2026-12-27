import { describe, expect, test, vi } from 'vitest';
import { displayLocalMutationFailure } from '~/lib/mutation-feedback/mutation-toast';

import { showInviteFailure } from './_invite-member-failure';

vi.mock('~/lib/mutation-feedback/mutation-toast', () => ({
	displayLocalMutationFailure: vi.fn<() => Promise<void>>(),
}));

const setup = () => {
	const handlers = {
		setEmailError: vi.fn<(error: { message: string }) => void>(),
		setRolesError: vi.fn<(error: { message: string }) => void>(),
		translateFieldError: () => 'field',
		translateResponseMessage: (
			_key: string,
			extensions: Record<string, unknown>,
		) =>
			typeof extensions.detail === 'string'
				? `At most 5 roles (${extensions.detail}).`
				: undefined,
		fallback: 'fallback',
		messages: {
			staffAccount: 'This address cannot be invited here.',
			roleGone: 'A role you picked no longer exists.',
			notAllowed: 'You cannot send this invitation.',
			seatLimitNext: 'Free a place first.',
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

	test('no place left in the organisation is told on the e-mail field with its limit', async () => {
		const handlers = {
			...setup(),
			translateResponseMessage: (
				_key: string,
				extensions: Record<string, unknown>,
			) => `Limit of ${String(extensions.limit)} people reached`,
		};

		await showInviteFailure(
			{
				status: 422,
				translationKey: 'tenant-seat-limit-reached',
				detail: 'x',
				additionalData: { limit: 5 },
			},
			handlers,
		);

		expect(handlers.setEmailError).toHaveBeenCalledWith({
			message: 'Limit of 5 people reached. Free a place first.',
		});
		expect(handlers.setRolesError).not.toHaveBeenCalled();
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

	test('a 403 is told in words that fit a removed sender too', async () => {
		const handlers = setup();

		await showInviteFailure(
			{ status: 403, translationKey: 'forbidden', detail: 'Forbidden' },
			handlers,
		);

		expect(handlers.setRolesError).toHaveBeenCalledWith({
			message: 'You cannot send this invitation.',
		});
	});

	test('a role whose permissions the sender no longer holds is told on the roles field', async () => {
		const handlers = setup();

		await showInviteFailure(
			{
				status: 403,
				translationKey: 'cannot-give-role-with-unheld-permissions',
				detail: 'You cannot give a role that has permissions you do not have',
			},
			handlers,
		);

		expect(handlers.setRolesError).toHaveBeenCalledWith({
			message: expect.stringContaining('permissions you do not have'),
		});
		expect(displayLocalMutationFailure).not.toHaveBeenCalled();
	});

	test('the full-access role the sender may not give is told on the roles field', async () => {
		const handlers = {
			...setup(),
			translateResponseMessage: () =>
				'Only an owner can give the Owner role. Reload the page.',
		};

		await showInviteFailure(
			{
				status: 403,
				translationKey: 'member-roles-owner-reserved',
				detail: 'Only a full-access member can assign the full-access role',
			},
			handlers,
		);

		expect(handlers.setRolesError).toHaveBeenCalledWith({
			message: 'Only an owner can give the Owner role. Reload the page.',
		});
		expect(displayLocalMutationFailure).not.toHaveBeenCalled();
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
			message: expect.stringContaining('At most 5 roles'),
		});
	});

	test('a plain 404 on the silenced « not-found » key still reaches the user as a toast', async () => {
		const handlers = setup();

		await showInviteFailure(
			{ status: 404, translationKey: 'not-found', detail: 'Not found' },
			handlers,
		);

		expect(displayLocalMutationFailure).toHaveBeenCalled();
		expect(handlers.setRolesError).not.toHaveBeenCalled();
	});
});
