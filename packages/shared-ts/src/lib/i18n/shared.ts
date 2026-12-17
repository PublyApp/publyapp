import type { SupportedNamespace } from './namespaces';

export const SUPPORTED_LANGUAGES = ['en', 'fr'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];
export const FALLBACK_LANGUAGE: SupportedLanguage = 'en';

export const isSupportedLanguage = (
	value: string | undefined | null,
): value is SupportedLanguage => value === 'en' || value === 'fr';

/** The supported language for any value, or the app fallback. */
export const resolveSupportedLanguage = (
	value: string | undefined | null,
): SupportedLanguage =>
	isSupportedLanguage(value) ? value : FALLBACK_LANGUAGE;

/**
 * Picks the supported language a browser prefers from an `Accept-Language`
 * value (`fr-CA,fr;q=0.9,en;q=0.8`): highest q first, region tags reduced to
 * their primary subtag, `*` and unknown languages skipped. Returns null when
 * nothing matches so each caller applies its own fallback.
 */
export const negotiateLanguage = (
	acceptLanguage: string | undefined | null,
): SupportedLanguage | null => {
	let best: { language: SupportedLanguage; quality: number } | null = null;
	for (const entry of (acceptLanguage ?? '').split(',')) {
		const [tag = '', ...params] = entry.trim().split(';');
		const primary = tag.trim().toLowerCase().split('-')[0] ?? '';
		const qParam = params.find((param) => param.trim().startsWith('q='));
		const quality = qParam ? Number(qParam.trim().slice(2)) : 1;
		if (
			isSupportedLanguage(primary) &&
			Number.isFinite(quality) &&
			quality > 0 &&
			(best === null || quality > best.quality)
		) {
			best = { language: primary, quality };
		}
	}
	return best?.language ?? null;
};

// Language names are displayed in their own tongue, not translated per-locale.
export const LOCALE_LABELS = {
	en: 'English',
	fr: 'Français',
} satisfies Record<SupportedLanguage, string>;

export const dirForLocale = (lng: string): 'ltr' | 'rtl' =>
	lng === 'ar' ? 'rtl' : 'ltr';

type JsonValue = string | { [key: string]: JsonValue };
export type NamespaceResource = Record<string, JsonValue>;
export type I18nResources = Partial<
	Record<
		SupportedLanguage,
		Partial<Record<SupportedNamespace, NamespaceResource>>
	>
>;
export type I18nLoadResult = {
	namespaces: SupportedNamespace[];
	resources: I18nResources;
	namespaceLoadError: string | null;
};
