/** Wire provider -> settings i18n label key. Unknown wire values have no key:
 * the caller shows the platform name as the API sent it rather than pretending
 * it is Bluesky. */
const PROVIDER_LABEL_KEYS = new Map<string, string>([
	['bluesky', 'provider-bluesky'],
	['mastodon', 'provider-mastodon'],
	['pixelfed', 'provider-pixelfed'],
	['discord_webhook', 'provider-discord'],
	['facebook', 'provider-facebook'],
	['instagram', 'provider-instagram'],
]);

export const providerLabel = (
	provider: string,
	t: (key: string) => string,
): string => {
	const key = PROVIDER_LABEL_KEYS.get(provider);
	return key === undefined ? provider : t(key);
};
