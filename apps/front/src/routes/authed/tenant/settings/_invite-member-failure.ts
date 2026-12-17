import { applyValidationFailure } from '~/lib/forms/apply-validation-failure';
import { displayLocalMutationFailure } from '~/lib/mutation-feedback/mutation-toast';
import {
	INVITE_EMAIL_FAILURE_KEYS,
	INVITE_ROLE_FAILURE_KEYS,
} from '~/lib/query/tenant-members';

import {
	getFailureMessage,
	toApiFailure,
} from '@org/shared-ts/lib/api-failure/to-api-failure';
import type {
	FieldErrorCode,
	ProblemFailure,
	ValidationFailure,
} from '@org/shared-ts/lib/api-failure/types';

type Handlers = {
	setEmailError: (error: { message: string }) => void;
	/** The roles field (the e-mail field when the roles are not shown). */
	setRolesError: (error: { message: string }) => void;
	/** Plain-words texts of the refusals the response keys cannot tell. */
	messages: {
		staffAccount: string;
		roleGone: string;
		notAllowed: string;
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
	failure: ProblemFailure | ValidationFailure,
	handlers: Handlers,
): string | undefined => {
	switch (failure.translationKey) {
		case 'not-found':
			// Only the 422 « roleIds are invalid »; a bare 404 is not about a role.
			return failure.kind === 'validation'
				? handlers.messages.roleGone
				: undefined;
		case 'forbidden':
			return handlers.messages.notAllowed;
		case 'too-many-roles-for-invitee':
			// The translator names the limit from the API detail.
			return getFailureMessage(failure, {
				translate: handlers.translateResponseMessage,
				fallback: handlers.fallback,
			});
		default:
			return undefined;
	}
};

/** Where a refused invitation is shown: refusals about the address or the roles
 * on their field, a 422 about anything else as a toast. The rest was toasted
 * by the mutation. */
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
	const rolesRefusal = toRolesRefusal(failure, handlers);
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
	// A silenced key nobody above claimed (a bare 404) must still reach the user.
	const isSilencedKey = INVITE_ROLE_FAILURE_KEYS.some(
		(key) => key === failure.translationKey,
	);
	if (!isMappedToEmail && (failure.kind === 'validation' || isSilencedKey)) {
		await displayLocalMutationFailure(error, handlers.fallback);
	}
};
