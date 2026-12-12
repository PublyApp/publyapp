import type { i18n as I18nInstance } from 'i18next';

import type {
	I18nResources,
	SupportedLanguage,
} from '@org/shared-ts/lib/i18n/shared';

/**
 * Copies already-loaded catalogues into an i18next instance, skipping empty bundles and the ones
 * the instance already holds. i18next then treats those namespaces as loaded and never fetches
 * them again, so the instance stays the single source of truth for what the page can translate.
 * Catalogues come from the page's own deploy: keys added by a newer deploy can show as keys
 * while offline, until the next successful load.
 */
export const seedI18nInstance = (
	instance: I18nInstance,
	locale: SupportedLanguage,
	resources: I18nResources,
): void => {
	for (const [namespace, bundle] of Object.entries(resources[locale] ?? {})) {
		if (
			Object.keys(bundle).length > 0 &&
			!instance.hasResourceBundle(locale, namespace)
		) {
			instance.addResourceBundle(locale, namespace, bundle, true, true);
		}
	}
};
