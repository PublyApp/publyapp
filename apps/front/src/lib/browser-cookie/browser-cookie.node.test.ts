/** @vitest-environment node */
import { describe, expect, test } from 'vitest';

import { readBrowserCookies } from './browser-cookie';

describe('readBrowserCookies on the server', () => {
	test('returns undefined when there is no document', () => {
		expect(readBrowserCookies()).toBeUndefined();
	});
});
