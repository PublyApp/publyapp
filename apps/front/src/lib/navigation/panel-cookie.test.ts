import { describe, expect, test } from 'vitest';

import { PANEL_COOKIE_KEY, readPanelOpen } from './panel-cookie';

describe('readPanelOpen', () => {
	test('the panel is open without a cookie', () => {
		expect(readPanelOpen(undefined)).toBe(true);
		expect(readPanelOpen('other=1')).toBe(true);
	});

	test('only the closed value closes it', () => {
		expect(readPanelOpen(`a=1; ${PANEL_COOKIE_KEY}=closed`)).toBe(false);
		expect(readPanelOpen(`${PANEL_COOKIE_KEY}=open`)).toBe(true);
		expect(readPanelOpen(`${PANEL_COOKIE_KEY}=junk`)).toBe(true);
	});
});
