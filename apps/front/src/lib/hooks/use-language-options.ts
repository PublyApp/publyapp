import { useTranslation } from 'react-i18next';
import { useSwitchLocale } from '~/lib/hooks/use-switch-locale';

import {
	isSupportedLanguage,
	LOCALE_LABELS,
	resolveSupportedLanguage,
	SUPPORTED_LANGUAGES,
} from '@org/shared-ts/lib/i18n/shared';

/**
 * The one place that turns the active i18n language into switcher state:
 * current value, the selectable options and a guarded `select` (no-op while a
 * switch is in flight or when the language is already active). Every
 * presenter (button, user-menu sub-menu) renders from this.
 */
export const useLanguageOptions = () => {
	const { i18n } = useTranslation('common');
	const { switchLocale, isSwitching } = useSwitchLocale();
	const current = resolveSupportedLanguage(i18n.resolvedLanguage);

	const select = (value: string) => {
		if (isSwitching || value === current || !isSupportedLanguage(value)) {
			return;
		}
		switchLocale(value);
	};

	return {
		current,
		isSwitching,
		select,
		options: SUPPORTED_LANGUAGES.map((locale) => ({
			locale,
			label: LOCALE_LABELS[locale],
		})),
	};
};
