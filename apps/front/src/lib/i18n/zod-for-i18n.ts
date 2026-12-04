import type { i18n as I18nInstance } from 'i18next';

import {
	FALLBACK_LANGUAGE,
	isSupportedLanguage,
} from '@org/shared-ts/lib/i18n/shared';
import { createZodI18n, type ZodI18n } from '@org/shared-ts/lib/zod/zod-i18n';

/**
 * Zod namespace bound to the live i18n instance's language, falling back to
 * the supported default. One copy for every schema factory a route builds
 * with `useMemo(() => …, [i18n])`.
 */
export const getZodForI18n = (instance: I18nInstance): ZodI18n => {
	const locale = isSupportedLanguage(instance.language)
		? instance.language
		: FALLBACK_LANGUAGE;

	return createZodI18n({
		i18n: {
			getFixedT: instance.getFixedT.bind(instance),
			t: instance.t.bind(instance),
		},
		locale,
	});
};
