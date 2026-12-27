import { applyValidationFailure } from '~/lib/forms/apply-validation-failure';
import { getLocalizedFailureMessage } from '~/lib/i18n/localized-failure-message';
import { displayLocalMutationFailure } from '~/lib/mutation-feedback/mutation-toast';
import {
	INVITE_EMAIL_FAILURE_KEYS,
	INVITE_ROLE_FAILURE_KEYS,
} from '~/lib/query/tenant-members';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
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
		/** What to do when the organisation has no place left. */
		seatLimitNext: string;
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
	messages: Handlers['messages'],
	cause: string,
): string | undefined => {
	switch (failure.translationKey) {
		case 'not-found':
			// Only the 422 « roleIds are invalid »; a bare 404 is not about a role.
			return failure.kind === 'validation' ? messages.roleGone : undefined;
		case 'forbidden':
			return messages.notAllowed;
		case 'member-roles-owner-reserved':
		case 'too-many-roles-for-invitee':
		case 'cannot-give-role-with-unheld-permissions':
			return cause;
		default:
			return undefined;
	}
};

/** Where a refused invitation is shown: address and role refusals on their field, a
 * 422 about anything else (or an unclaimed silenced key) as a toast. */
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
	// The API cause, translated (the roles limit names its number).
	const cause = getLocalizedFailureMessage(failure, {
		translate: handlers.translateResponseMessage,
		fallback: handlers.fallback,
	});
	const rolesRefusal = toRolesRefusal(failure, handlers.messages, cause);
	if (rolesRefusal !== undefined) {
		handlers.setRolesError({ message: rolesRefusal });
		return;
	}
	if (isEmailRefusal(failure.translationKey)) {
		const isSeatLimit = failure.translationKey === 'tenant-seat-limit-reached';
		handlers.setEmailError({
			message: isSeatLimit
				? `${cause}. ${handlers.messages.seatLimitNext}`
				: cause,
		});
		return;
	}
	const isMappedToEmail = applyValidationFailure(
		failure,
		['email'],
		(_field, fieldError) => handlers.setEmailError(fieldError),
		handlers.translateFieldError,
	);
	const isSilencedKey = INVITE_ROLE_FAILURE_KEYS.some(
		(key) => key === failure.translationKey,
	);
	if (!isMappedToEmail && (failure.kind === 'validation' || isSilencedKey)) {
		await displayLocalMutationFailure(error, handlers.fallback);
	}
};
