import { describe, expect, test } from 'vitest';

import { isAbsoluteHttpUrl } from './url';

describe('isAbsoluteHttpUrl', () => {
	test.each([
		'http://example.com',
		'https://example.com',
		'https://example.com/path?q=1#fragment',
		'HTTP://EXAMPLE.COM',
	])('accepts %s', (value) => {
		expect(isAbsoluteHttpUrl(value)).toBe(true);
	});

	test.each([
		'example.com',
		'/files/logo.png',
		'/path',
		'',
		'   ',
		'ftp://example.com',
		'mailto:user@example.com',
		'javascript:alert(1)',
		'http://',
	])('rejects %s', (value) => {
		expect(isAbsoluteHttpUrl(value)).toBe(false);
	});
});
