import { useTranslation } from 'react-i18next';

import type { FieldErrorCode } from '@org/shared-ts/lib/api-failure/types';

const VALIDATION_NAMESPACE = 'validation';
const FALLBACK_CODE = 'invalid';

/**
 * A field error code (`min_length` + `{ min: '12' }`) as text in the viewer's
 * language, from the always-loaded `validation` namespace. A code the catalogue
 * does not know reads as the generic "not valid" sentence, never as the code or
 * the API's English message.
 */
export const useFieldErrorTranslator = () => {
	const { t, i18n } = useTranslation(VALIDATION_NAMESPACE);

	return ({ code, params }: FieldErrorCode): string =>
		t(i18n.exists(code, { ns: VALIDATION_NAMESPACE }) ? code : FALLBACK_CODE, {
			...params,
			ns: VALIDATION_NAMESPACE,
		});
};
