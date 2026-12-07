import { parse as parseCookie } from 'cookie';

import { LOCALE_COOKIE_KEY } from '@org/shared-ts/lib/constants';
import {
	FALLBACK_LANGUAGE,
	isSupportedLanguage,
	negotiateLanguage,
	type SupportedLanguage,
} from '@org/shared-ts/lib/i18n/shared';

const normalizeLocale = (
	value: string | null | undefined,
): SupportedLanguage => {
	if (isSupportedLanguage(value)) {
		return value;
	}
	return FALLBACK_LANGUAGE;
};

export const resolveLocaleFromCookie = (
	cookieHeader: string | undefined,
): SupportedLanguage => {
	const parsed = parseCookie(cookieHeader ?? '');
	return normalizeLocale(parsed[LOCALE_COOKIE_KEY]);
};

/**
 * First-visit resolution, in order: explicit cookie choice, the browser's
 * `Accept-Language`, then the fallback. Never writes the cookie: only an
 * explicit choice does.
 */
export const negotiateLocale = (
	cookieHeader: string | undefined,
	acceptLanguage: string | null | undefined,
): SupportedLanguage => {
	const fromCookie = parseCookie(cookieHeader ?? '')[LOCALE_COOKIE_KEY];
	if (isSupportedLanguage(fromCookie)) {
		return fromCookie;
	}
	return negotiateLanguage(acceptLanguage) ?? FALLBACK_LANGUAGE;
};
