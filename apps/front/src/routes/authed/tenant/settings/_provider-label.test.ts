import { describe, expect, test } from 'vitest';

import { providerLabel } from './_provider-label';

const t = (key: string): string => `t:${key}`;

describe('providerLabel', () => {
	test('ItShouldTranslateANetworkTheDescriptorsKnow', () => {
		expect(providerLabel('facebook', t)).toBe('t:settings:provider-facebook');
	});

	test('ItShouldNameANetworkAnAggregatorCanReturn', () => {
		expect(providerLabel('twitter', t)).toBe('X (Twitter)');
		expect(providerLabel('linkedin', t)).toBe('LinkedIn');
		expect(providerLabel('whatsapp', t)).toBe('WhatsApp');
	});

	test('ItShouldMakeAnUnknownWireWordReadable', () => {
		expect(providerLabel('some_new_network', t)).toBe('Some New Network');
		expect(providerLabel('', t)).toBe('');
	});
});
