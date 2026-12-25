import {
	getFailureMessage,
	toApiFailure,
} from '@org/shared-ts/lib/api-failure/to-api-failure';
import type { ApiFailure } from '@org/shared-ts/lib/api-failure/types';

import { getBrowserI18n } from './browser-i18n';
import { createResponseMessageTranslator } from './use-response-message-translator';

type GetFailureMessageOptions = Parameters<typeof getFailureMessage>[1];

const getTranslator = () => {
	const i18n = getBrowserI18n();
	if (i18n === undefined) {
		return undefined;
	}
	return createResponseMessageTranslator(i18n.t, i18n);
};

/**
 * `getFailureMessage` in the viewer's language: the backend `translationKey`
 * resolves through the shared response-message translator, so a screen needs no
 * hook to show a server refusal in French. Server-side, with no browser i18n
 * registered yet, it behaves like `getFailureMessage`.
 */
export const getLocalizedFailureMessage = (
	failure: ApiFailure,
	options?: GetFailureMessageOptions,
): string =>
	getFailureMessage(failure, {
		...options,
		translate: options?.translate ?? getTranslator(),
	});

/**
 * `toApiFailure` whose server field messages are in the viewer's language. A
 * handler-built refusal sends one English sentence for one field and no field
 * code (« This workspace code is already taken »); its `translationKey` names
 * that sentence, so it replaces the English text. Fields with a code, a field
 * named by an address, and refusals naming several fields keep what the server
 * sent.
 */
export const toLocalizedFailure = (error: unknown): ApiFailure => {
	const failure = toApiFailure(error);
	const translate = getTranslator();
	if (
		failure.kind !== 'validation' ||
		failure.translationKey === undefined ||
		translate === undefined
	) {
		return failure;
	}

	const uncoded = Object.keys(failure.fieldErrors).filter(
		(field) => !failure.fieldErrorCodes?.[field]?.length,
	);
	const [field] = uncoded;
	if (uncoded.length !== 1 || field === undefined || field.includes('@')) {
		return failure;
	}

	const message = translate(failure.translationKey, {
		...failure.extensions,
		detail: failure.detail ?? null,
	});
	if (message === undefined) {
		return failure;
	}
	return {
		...failure,
		fieldErrors: { ...failure.fieldErrors, [field]: [message] },
	};
};
