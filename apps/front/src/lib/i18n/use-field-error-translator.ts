import { useTranslation } from 'react-i18next';

import type { FieldErrorCode } from '@org/shared-ts/lib/api-failure/types';

const VALIDATION_NAMESPACE = 'validation';
const FALLBACK_CODE = 'invalid';

// Codes whose sentence has singular/plural forms, and the parameter that counts them.
const COUNT_PARAM_BY_CODE: ReadonlyMap<string, string> = new Map([
	['min_length', 'min'],
	['max_length', 'max'],
	['exact_length', 'length'],
]);

type Translator = {
	t: (key: string, options: Record<string, unknown>) => string;
	exists: (key: string, options: Record<string, unknown>) => boolean;
};

/** The generic "not valid" sentence: said when nothing more precise can be. */
export const translateInvalidField = (i18n: Translator): string =>
	i18n.t(FALLBACK_CODE, { ns: VALIDATION_NAMESPACE });

/**
 * A field error code (`min_length` + `{ min: '12' }`) as text in the viewer's
 * language, from the always-loaded `validation` namespace. A code the catalogue
 * does not know reads as the generic "not valid" sentence, never as the code or
 * the API's English message.
 */
export const translateFieldErrorCode = (
	i18n: Translator,
	{ code, params }: FieldErrorCode,
): string => {
	const countParam = COUNT_PARAM_BY_CODE.get(code);
	const counted = Number(params[countParam ?? '']);
	const count = Number.isNaN(counted) ? undefined : counted;
	const known = i18n.exists(code, { ns: VALIDATION_NAMESPACE, count });
	return i18n.t(known ? code : FALLBACK_CODE, {
		...params,
		ns: VALIDATION_NAMESPACE,
		count,
	});
};

export const useFieldErrorTranslator = () => {
	const { t, i18n } = useTranslation(VALIDATION_NAMESPACE);

	return (error: FieldErrorCode): string =>
		translateFieldErrorCode(
			{ t, exists: (key, options) => i18n.exists(key, options) },
			error,
		);
};
