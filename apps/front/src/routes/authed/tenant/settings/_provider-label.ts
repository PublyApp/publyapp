import {
	isSupportedProvider,
	providerLabelKey,
} from '~/lib/providers/provider-descriptors';

/** The label of a network, from the shared descriptors. A wire value the
 * descriptors do not know shows as the API sent it, never as Bluesky. */
export const providerLabel = (
	provider: string,
	t: (key: string) => string,
): string =>
	isSupportedProvider(provider) ? t(providerLabelKey(provider)) : provider;
