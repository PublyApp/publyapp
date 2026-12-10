import { describe, expect, test } from 'vitest';

import {
	PROVIDER_DESCRIPTORS,
	PROVIDER_WIRES,
	connectableProviders,
	isSupportedProvider,
	providerHasVisibility,
	providerLabelKey,
	reconnectFlowOf,
} from './provider-descriptors';

// Mirrors `SocialProvider` in apps/api (snake_case wire values).
const API_WIRE_VALUES = [
	'bluesky',
	'mastodon',
	'pixelfed',
	'discord_webhook',
	'facebook',
	'instagram',
];

describe('provider descriptors', () => {
	test('ItShouldHaveADescriptorForEveryApiProviderWireValue', () => {
		expect([...PROVIDER_WIRES].sort()).toEqual([...API_WIRE_VALUES].sort());
		for (const wire of API_WIRE_VALUES) {
			expect(
				PROVIDER_DESCRIPTORS[wire as keyof typeof PROVIDER_DESCRIPTORS],
			).toBeDefined();
		}
	});

	test('ItShouldNeverLabelAnUnknownProviderAsAnotherNetwork', () => {
		expect(providerLabelKey('threads')).toBe('settings:provider-unknown');
		expect(providerLabelKey('')).toBe('settings:provider-unknown');
		expect(providerLabelKey('bluesky')).toBe('settings:provider-bluesky');
		expect(providerLabelKey('discord_webhook')).toBe(
			'settings:provider-discord',
		);
	});

	test('ItShouldKnowWhichProvidersHaveAVisibility', () => {
		expect(providerHasVisibility('mastodon')).toBe(true);
		expect(providerHasVisibility('pixelfed')).toBe(true);
		expect(providerHasVisibility('bluesky')).toBe(false);
		expect(providerHasVisibility('threads')).toBe(false);
	});

	test('ItShouldSupportExactlyTheDescribedProviders', () => {
		for (const wire of API_WIRE_VALUES) {
			expect(isSupportedProvider(wire)).toBe(true);
		}
		expect(isSupportedProvider('threads')).toBe(false);
	});

	test('ItShouldListConnectButtonsWithBlueskyPrimaryAndLast', () => {
		const buttons = connectableProviders();
		expect(buttons.map((button) => button.provider)).toEqual([
			'mastodon',
			'pixelfed',
			'discord_webhook',
			'bluesky',
		]);
		expect(buttons.filter((button) => button.primary)).toHaveLength(1);
	});

	test('ItShouldResolveTheReconnectFlowPerProvider', () => {
		expect(reconnectFlowOf('mastodon')).toBe('fediverse');
		expect(reconnectFlowOf('pixelfed')).toBe('fediverse');
		expect(reconnectFlowOf('discord_webhook')).toBe('discord');
		expect(reconnectFlowOf('bluesky')).toBe('bluesky');
		expect(reconnectFlowOf('facebook')).toBeNull();
		expect(reconnectFlowOf('threads')).toBeNull();
	});
});
