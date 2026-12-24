import { describe, expect, test } from 'vitest';

import { describeUserAgent } from './describe-user-agent';

const CHROME_WINDOWS =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const EDGE_WINDOWS = `${CHROME_WINDOWS} Edg/120.0.0.0`;
const FIREFOX_LINUX =
	'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0';
const SAFARI_MAC =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15';
const SAFARI_IPHONE =
	'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1';
const CHROME_ANDROID =
	'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

describe('describeUserAgent', () => {
	test.each([
		['Chrome on Windows', CHROME_WINDOWS, 'Chrome', 'Windows', 'desktop'],
		['Edge (not Chrome)', EDGE_WINDOWS, 'Edge', 'Windows', 'desktop'],
		['Firefox on Linux', FIREFOX_LINUX, 'Firefox', 'Linux', 'desktop'],
		['Safari on macOS', SAFARI_MAC, 'Safari', 'macOS', 'desktop'],
		['Safari on iPhone', SAFARI_IPHONE, 'Safari', 'iPhone', 'mobile'],
		[
			'Chrome on Android (not Linux)',
			CHROME_ANDROID,
			'Chrome',
			'Android',
			'mobile',
		],
	])('%s', (_name, ua, browser, os, device) => {
		expect(describeUserAgent(ua)).toEqual({
			kind: 'browser',
			browser,
			os,
			device,
		});
	});

	test('a browser on an unrecognised system keeps its name only', () => {
		expect(describeUserAgent('Mozilla/5.0 (Plan9) Firefox/121.0')).toEqual({
			kind: 'browser',
			browser: 'Firefox',
			os: null,
			device: 'unknown',
		});
	});

	test('our mobile app, on iOS and on Android', () => {
		expect(
			describeUserAgent('PublyApp/12 CFNetwork/1494.0.7 Darwin/23.4.0'),
		).toEqual({ kind: 'app' });
		expect(describeUserAgent('okhttp/4.12.0')).toEqual({ kind: 'app' });
	});

	test.each([undefined, null, '', '   ', 'curl/8.4.0', 'x'.repeat(300)])(
		'unknown for %j',
		(ua) => {
			expect(describeUserAgent(ua)).toEqual({ kind: 'unknown' });
		},
	);
});
