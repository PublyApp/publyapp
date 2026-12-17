import {
	isSupportedProvider,
	providerLabelKey,
} from '~/lib/providers/provider-descriptors';

/** Networks an aggregator can list that PublyApp does not publish to yet:
 * proper names, so they are not translated. */
const AGGREGATOR_NETWORK_NAMES: ReadonlyMap<string, string> = new Map([
	['twitter', 'X (Twitter)'],
	['linkedin', 'LinkedIn'],
	['tiktok', 'TikTok'],
	['youtube', 'YouTube'],
	['pinterest', 'Pinterest'],
	['reddit', 'Reddit'],
	['threads', 'Threads'],
	['telegram', 'Telegram'],
	['whatsapp', 'WhatsApp'],
	['snapchat', 'Snapchat'],
	['googlebusiness', 'Google Business Profile'],
]);

const humanise = (wire: string): string =>
	wire
		.split(/[_\s-]+/)
		.filter(Boolean)
		.map((word) => word.charAt(0).toUpperCase() + word.slice(1))
		.join(' ');

/** The label of a network: the shared descriptors first, then the aggregator
 * names above, then the wire word made readable (never Bluesky, never raw). */
export const providerLabel = (
	provider: string,
	t: (key: string) => string,
): string => {
	if (isSupportedProvider(provider)) {
		return t(providerLabelKey(provider));
	}

	return (
		AGGREGATOR_NETWORK_NAMES.get(provider) ?? (humanise(provider) || provider)
	);
};
