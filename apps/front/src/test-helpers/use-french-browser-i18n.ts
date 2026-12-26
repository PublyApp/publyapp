import { createInstance } from 'i18next';
import resourceFR from '~/i18n/locales/fr';
import { registerBrowserI18n } from '~/lib/i18n/browser-i18n';

/** Makes refusals read as a French user sees them; pair with `useNoBrowserI18n`. */
export const useFrenchBrowserI18n = (): void => {
	const french = createInstance();
	void french.init({
		lng: 'fr',
		defaultNS: 'common',
		ns: ['common', 'response-message', 'validation'],
		resources: {
			fr: {
				common: resourceFR.common,
				'response-message': resourceFR['response-message'],
				validation: resourceFR.validation,
			},
		},
		interpolation: { escapeValue: false },
		initAsync: false,
	});
	registerBrowserI18n(french);
};

export const useNoBrowserI18n = (): void => {
	registerBrowserI18n(undefined);
};
