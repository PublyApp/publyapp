import {
	getFailureMessage,
	toApiFailure,
} from '@org/shared-ts/lib/api-failure/to-api-failure';
import type { ApiFailure } from '@org/shared-ts/lib/api-failure/types';

import { getBrowserI18n } from './browser-i18n';
import {
	translateFieldErrorCode,
	translateInvalidField,
} from './use-field-error-translator';
import {
	createResponseMessageTranslator,
	isEnglishLanguage,
} from './use-response-message-translator';

type GetFailureMessageOptions = Parameters<typeof getFailureMessage>[1];

const getTranslator = () => {
	const i18n = getBrowserI18n();
	if (i18n === undefined) {
		return undefined;
	}
	return createResponseMessageTranslator(i18n.t, i18n);
};

/**
 * `getFailureMessage` in the viewer's language, the one way a screen words a
 * server failure. Outside English the API's own `detail` is never shown: the
 * `translationKey` resolves through the response-message translator, a failure
 * with no usable key says the screen's own `fallback` sentence (or a generic
 * one), and a dropped connection says so in one translated sentence, in every language. English,
 * and a server render with no language registered yet, keep `getFailureMessage`.
 */
export const getLocalizedFailureMessage = (
	failure: ApiFailure,
	options?: GetFailureMessageOptions,
): string => {
	const i18n = getBrowserI18n();
	const translate = options?.translate ?? getTranslator();
	if (i18n !== undefined && failure.kind === 'network') {
		return i18n.t('common:mutation-network-failure');
	}
	if (i18n === undefined || isEnglishLanguage(i18n)) {
		return getFailureMessage(failure, { ...options, translate });
	}

	switch (failure.kind) {
		case 'abort':
			return '';
		case 'network':
			return i18n.t('common:mutation-network-failure');
		case 'unknown':
			return options?.fallback ?? i18n.t('common:an-error-occurred');
		case 'problem':
		case 'validation':
			return (
				(failure.translationKey === undefined
					? undefined
					: translate?.(failure.translationKey, {
							...failure.extensions,
							detail: failure.detail ?? null,
						})) ??
				options?.fallback ??
				i18n.t('common:an-error-occurred')
			);
	}
};

/**
 * `toApiFailure` whose server field messages are in the viewer's language.
 * Outside English: a field with an error code says the code's sentence; the one
 * field of a refusal built by hand says its `translationKey` sentence; any other
 * field says the generic "not valid" sentence. Fields named by an address keep
 * the server text (the address refusal words them, see `address-refusal-message`).
 */
export const toLocalizedFailure = (error: unknown): ApiFailure => {
	const failure = toApiFailure(error);
	const i18n = getBrowserI18n();
	if (
		failure.kind !== 'validation' ||
		i18n === undefined ||
		isEnglishLanguage(i18n)
	) {
		return failure;
	}

	const fields = Object.keys(failure.fieldErrors).filter(
		(field) => !field.includes('@'),
	);
	const uncoded = fields.filter(
		(field) => !failure.fieldErrorCodes?.[field]?.length,
	);
	const keyMessage =
		failure.translationKey === undefined || uncoded.length !== 1
			? undefined
			: getTranslator()?.(failure.translationKey, {
					...failure.extensions,
					detail: failure.detail ?? null,
				});
	const fieldTranslator = {
		t: (key: string, options: Record<string, unknown>) => i18n.t(key, options),
		exists: (key: string, options: Record<string, unknown>) =>
			i18n.exists(key, options),
	};
	const fieldErrors = { ...failure.fieldErrors };
	for (const field of fields) {
		const codes = failure.fieldErrorCodes?.[field] ?? [];
		fieldErrors[field] = codes.length
			? codes.map((code) => translateFieldErrorCode(fieldTranslator, code))
			: [keyMessage ?? translateInvalidField(fieldTranslator)];
	}
	return { ...failure, fieldErrors };
};

/** The first message a refused request put on a field, if it named that field. */
export const getFieldMessage = (
	failure: ApiFailure,
	field: string,
): string | undefined =>
	failure.kind === 'validation' ? failure.fieldErrors[field]?.[0] : undefined;
