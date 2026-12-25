/** @vitest-environment jsdom */
import { afterEach, describe, expect, test, vi } from 'vitest';

afterEach(() => {
	vi.restoreAllMocks();
});

import { readBrowserCookies, writeBrowserCookie } from './browser-cookie';

describe('readBrowserCookies', () => {
	test('returns the raw cookie string of the document', () => {
		vi.spyOn(document, 'cookie', 'get').mockReturnValue('probe=1; other=2');

		expect(readBrowserCookies()).toBe('probe=1; other=2');
	});
});

describe('writeBrowserCookie', () => {
	test('writes a site-wide cookie and says it reads back', () => {
		const set = vi.spyOn(document, 'cookie', 'set');

		expect(writeBrowserCookie('probe', 'closed')).toBe(true);
		expect(set).toHaveBeenCalledWith(
			'probe=closed; Path=/; Max-Age=31536000; SameSite=Lax',
		);
		expect(document.cookie).toContain('probe=closed');
	});

	test('says no when the value does not read back', () => {
		vi.spyOn(document, 'cookie', 'set').mockImplementation(() => undefined);

		expect(writeBrowserCookie('never', 'x')).toBe(false);
	});
});
