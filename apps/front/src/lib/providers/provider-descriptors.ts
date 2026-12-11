/** Which drawer a connect button opens (state key of the integrations page). */
export type ConnectDrawerKey =
	| 'mastodonOpen'
	| 'pixelfedOpen'
	| 'discordOpen'
	| 'connectOpen';

/** Native reconnect flow of a network; null when it re-syncs elsewhere
 * (aggregated networks go through their aggregator). */
export type ReconnectFlow = 'fediverse' | 'discord' | 'bluesky';

export type ProviderDescriptor = {
	/** Namespace-qualified i18n key of the network's name (the key-coverage guard resolves an unqualified labelKey against 'common'). */
	labelKey: string;
	/** Posts on this network carry a visibility (#2186). */
	hasVisibility: boolean;
	reconnectFlow: ReconnectFlow | null;
	/** Native connect button; null when the network connects another way. */
	connect: {
		drawer: ConnectDrawerKey;
		labelKey: string;
		primary: boolean;
	} | null;
};

/** The single table of network knowledge, keyed by the API wire value
 * (`SocialProvider`, snake_case). Adding a network is one entry here (Strategy
 * as data: a kind -> data lookup is a table, not a class per kind). Order is
 * the connect-button order. */
export const PROVIDER_DESCRIPTORS = {
	mastodon: {
		labelKey: 'settings:provider-mastodon',
		hasVisibility: true,
		reconnectFlow: 'fediverse',
		connect: {
			drawer: 'mastodonOpen',
			labelKey: 'settings:connect-mastodon',
			primary: false,
		},
	},
	pixelfed: {
		labelKey: 'settings:provider-pixelfed',
		hasVisibility: true,
		reconnectFlow: 'fediverse',
		connect: {
			drawer: 'pixelfedOpen',
			labelKey: 'settings:connect-pixelfed',
			primary: false,
		},
	},
	discord_webhook: {
		labelKey: 'settings:provider-discord',
		hasVisibility: false,
		reconnectFlow: 'discord',
		connect: {
			drawer: 'discordOpen',
			labelKey: 'settings:connect-discord',
			primary: false,
		},
	},
	bluesky: {
		labelKey: 'settings:provider-bluesky',
		hasVisibility: false,
		reconnectFlow: 'bluesky',
		connect: {
			drawer: 'connectOpen',
			labelKey: 'settings:connect-bluesky',
			primary: true,
		},
	},
	facebook: {
		labelKey: 'settings:provider-facebook',
		hasVisibility: false,
		reconnectFlow: null,
		connect: null,
	},
	instagram: {
		labelKey: 'settings:provider-instagram',
		hasVisibility: false,
		reconnectFlow: null,
		connect: null,
	},
} as const satisfies Record<string, ProviderDescriptor>;

export type ProviderWire = keyof typeof PROVIDER_DESCRIPTORS;

export const PROVIDER_WIRES = Object.keys(
	PROVIDER_DESCRIPTORS,
) as ProviderWire[];

/** Neutral label for a wire value with no descriptor: never another network's. */
const UNKNOWN_PROVIDER_LABEL_KEY = 'settings:provider-unknown';

const descriptorOf = (provider: string): ProviderDescriptor | undefined =>
	Object.hasOwn(PROVIDER_DESCRIPTORS, provider)
		? PROVIDER_DESCRIPTORS[provider as ProviderWire]
		: undefined;

export const isSupportedProvider = (provider: string): boolean =>
	descriptorOf(provider) !== undefined;

export const providerLabelKey = (provider: string): string =>
	descriptorOf(provider)?.labelKey ?? UNKNOWN_PROVIDER_LABEL_KEY;

export const providerHasVisibility = (provider: string): boolean =>
	descriptorOf(provider)?.hasVisibility ?? false;

export const reconnectFlowOf = (provider: string): ReconnectFlow | null =>
	descriptorOf(provider)?.reconnectFlow ?? null;

/** Providers with a native connect button, in display order. */
export const connectableProviders = () =>
	PROVIDER_WIRES.flatMap((provider) => {
		const { connect } = PROVIDER_DESCRIPTORS[provider];
		return connect === null ? [] : [{ provider, ...connect }];
	});
