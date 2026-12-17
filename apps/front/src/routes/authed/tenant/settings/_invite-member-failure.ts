import { applyValidationFailure } from '~/lib/forms/apply-validation-failure';
import { displayLocalMutationFailure } from '~/lib/mutation-feedback/mutation-toast';
import { INVITE_EMAIL_FAILURE_KEYS } from '~/lib/query/tenant-members';

import {
	getFailureMessage,
	toApiFailure,
} from '@org/shared-ts/lib/api-failure/to-api-failure';
import type { FieldErrorCode } from '@org/shared-ts/lib/api-failure/types';

type Handlers = {
	setEmailError: (error: { message: string }) => void;
	/** Where a refusal about the roles is shown (the roles field, or the e-mail
	 * field when the member cannot see the roles). */
	setRolesError: (error: { message: string }) => void;
	/** Plain-words texts of the refusals the response keys cannot tell. */
	messages: {
		staffAccount: string;
		roleGone: string;
		notAllowed: string;
		tooManyRoles: (max: string) => string;
	};
	translateFieldError: (error: FieldErrorCode) => string;
	translateResponseMessage: (
		key: string,
		extensions: Record<string, unknown>,
	) => string | undefined;
	fallback: string;
};

const isEmailRefusal = (translationKey: string | undefined) =>
	INVITE_EMAIL_FAILURE_KEYS.some((key) => key === translationKey);

const toRolesRefusal = (
	failure: {
		kind: 'problem' | 'validation';
		translationKey: string | undefined;
		detail: string | undefined;
	},
	messages: Handlers['messages'],
): string | undefined => {
	switch (failure.translationKey) {
		case 'not-found':
			// Only the 422 « roleIds are invalid »; a bare 404 is not about a role.
			return failure.kind === 'validation' ? messages.roleGone : undefined;
		case 'forbidden':
			return messages.notAllowed;
		case 'too-many-roles-for-invitee':
			// The API detail names the limit (« Cannot assign more than 5 roles »).
			return messages.tooManyRoles(/\d+/.exec(failure.detail ?? '')?.[0] ?? '');
		default:
			return undefined;
	}
};

/**
 * Where a refused invitation is shown. The mutation already toasted every
 * refusal except two kinds, which belong to this form: the address is already a
 * member / already invited (409) and a 422 on the e-mail go on the e-mail
 * field with the API cause; a 422 about anything else is toasted here.
 */
export const showInviteFailure = async (
	error: unknown,
	handlers: Handlers,
): Promise<void> => {
	const failure = toApiFailure(error);
	if (failure.kind !== 'problem' && failure.kind !== 'validation') {
		return;
	}
	if (failure.translationKey === 'user-has-staff-account') {
		handlers.setEmailError({ message: handlers.messages.staffAccount });
		return;
	}
	const rolesRefusal = toRolesRefusal(failure, handlers.messages);
	if (rolesRefusal !== undefined) {
		handlers.setRolesError({ message: rolesRefusal });
		return;
	}
	if (isEmailRefusal(failure.translationKey)) {
		handlers.setEmailError({
			message: getFailureMessage(failure, {
				translate: handlers.translateResponseMessage,
				fallback: handlers.fallback,
			}),
		});
		return;
	}
	const isMappedToEmail = applyValidationFailure(
		failure,
		['email'],
		(_field, fieldError) => handlers.setEmailError(fieldError),
		handlers.translateFieldError,
	);
	if (!isMappedToEmail && failure.kind === 'validation') {
		await displayLocalMutationFailure(error, handlers.fallback);
	}
};
