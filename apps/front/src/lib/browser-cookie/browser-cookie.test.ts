/** @vitest-environment jsdom */
import { describe, expect, test, vi } from 'vitest';

import { readBrowserCookies } from './browser-cookie';

describe('readBrowserCookies', () => {
	test('returns the raw cookie string of the document', () => {
		vi.spyOn(document, 'cookie', 'get').mockReturnValue('probe=1; other=2');

		expect(readBrowserCookies()).toBe('probe=1; other=2');
	});
});
