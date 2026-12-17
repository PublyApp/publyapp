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
	translateFieldError: (error: FieldErrorCode) => string;
	translateResponseMessage: (
		key: string,
		extensions: Record<string, unknown>,
	) => string | undefined;
	fallback: string;
};

const isEmailRefusal = (translationKey: string | undefined) =>
	INVITE_EMAIL_FAILURE_KEYS.some((key) => key === translationKey);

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
	if (
		(failure.kind === 'problem' || failure.kind === 'validation') &&
		isEmailRefusal(failure.translationKey)
	) {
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
