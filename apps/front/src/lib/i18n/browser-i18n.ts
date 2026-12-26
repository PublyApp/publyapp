import type { i18n as I18nInstance } from 'i18next';

let browserI18n: I18nInstance | undefined;

/** Browser only: the server shares one process between viewers, so it never keeps one. */
export const registerBrowserI18n = (
	instance: I18nInstance | undefined,
): void => {
	if (typeof window === 'undefined') {
		return;
	}
	browserI18n = instance;
};

/** The viewer's i18n instance, for code that words text outside a component. */
export const getBrowserI18n = (): I18nInstance | undefined => browserI18n;
