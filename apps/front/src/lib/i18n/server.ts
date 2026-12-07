import { parse as parseCookie } from 'cookie';

import { LOCALE_COOKIE_KEY } from '@org/shared-ts/lib/constants';
import {
	FALLBACK_LANGUAGE,
	isSupportedLanguage,
	negotiateLanguage,
	type SupportedLanguage,
} from '@org/shared-ts/lib/i18n/shared';

/** The explicit cookie choice, or `null` when it is absent or unsupported. */
export const resolveLocaleFromCookie = (
	cookieHeader: string | undefined,
): SupportedLanguage | null => {
	const parsed = parseCookie(cookieHeader ?? '');
	const locale = parsed[LOCALE_COOKIE_KEY];
	return isSupportedLanguage(locale) ? locale : null;
};

/**
 * First-visit resolution, in order: explicit cookie choice, the browser's
 * `Accept-Language`, then the fallback. Never writes the cookie: only an
 * explicit choice does.
 */
export const negotiateLocale = (
	cookieHeader: string | undefined,
	acceptLanguage: string | null | undefined,
): SupportedLanguage =>
	resolveLocaleFromCookie(cookieHeader) ??
	negotiateLanguage(acceptLanguage) ??
	FALLBACK_LANGUAGE;
