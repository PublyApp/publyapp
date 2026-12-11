import type { SupportedNamespace } from '@org/shared-ts/lib/i18n/namespaces';
import type {
	I18nLoadResult,
	I18nResources,
	NamespaceResource,
	SupportedLanguage,
} from '@org/shared-ts/lib/i18n/shared';

type LanguageBundles = Partial<Record<SupportedNamespace, NamespaceResource>>;

const isLoaded = (bundle: NamespaceResource | undefined): boolean =>
	bundle !== undefined && Object.keys(bundle).length > 0;

/**
 * Catalogues the page already showed (server payload or a successful client load), per locale.
 * Namespaces are fetched lazily over HTTP, so offline a navigation loads nothing: without this
 * memory the shell and the offline screen would render raw keys (#2763).
 */
const lastKnown = new Map<SupportedLanguage, LanguageBundles>();

export const rememberResources = (
	locale: SupportedLanguage,
	resources: I18nResources,
): void => {
	const next = { ...lastKnown.get(locale) };
	for (const [namespace, bundle] of Object.entries(resources[locale] ?? {})) {
		if (isLoaded(bundle)) {
			next[namespace as SupportedNamespace] = bundle;
		}
	}
	lastKnown.set(locale, next);
};

/** Fills every namespace a failed load left empty with the last catalogue shown for it. */
export const withLastKnownResources = (
	locale: SupportedLanguage,
	result: I18nLoadResult,
): I18nLoadResult => {
	if (result.namespaceLoadError === null) {
		rememberResources(locale, result.resources);
		return result;
	}
	const known = lastKnown.get(locale) ?? {};
	const current = result.resources[locale] ?? {};
	const merged: LanguageBundles = {};
	for (const namespace of result.namespaces) {
		const bundle = current[namespace];
		merged[namespace] = isLoaded(bundle) ? bundle : (known[namespace] ?? {});
	}
	return { ...result, resources: { [locale]: merged } };
};
