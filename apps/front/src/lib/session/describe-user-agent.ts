export type DeviceKind = 'desktop' | 'mobile' | 'unknown';

/** What a session's raw User-Agent says about the device. Names are proper
 * nouns (never translated); the page words « on », the app and « unknown ». */
export type DeviceDescription =
	| { kind: 'app' }
	| { kind: 'browser'; browser: string; os: string | null; device: DeviceKind }
	| { kind: 'unknown' };

// First match wins: Edge and Opera also say « Chrome », Chrome also says « Safari ».
const BROWSERS: ReadonlyArray<readonly [string, RegExp]> = [
	['Edge', /\b(?:Edg|EdgA|EdgiOS|Edge)\//],
	['Opera', /\b(?:OPR|OPiOS)\//],
	['Firefox', /\b(?:Firefox|FxiOS)\//],
	['Chrome', /\b(?:Chrome|CriOS)\//],
	['Safari', /\bSafari\//],
];

// First match wins: Android also says « Linux », iPhone also says « Mac OS X ».
const SYSTEMS: ReadonlyArray<readonly [string, RegExp, DeviceKind]> = [
	['iPhone', /\biPhone\b/, 'mobile'],
	['iPad', /\biPad\b/, 'mobile'],
	['Android', /\bAndroid\b/, 'mobile'],
	['Windows', /\bWindows\b/, 'desktop'],
	['macOS', /\bMacintosh\b/, 'desktop'],
	['Linux', /\b(?:Linux|X11)\b/, 'desktop'],
];

// Our own app signs in from the device, not from a browser: iOS sends
// `PublyApp/<build> CFNetwork/… Darwin/…` (the executable's name) and Android
// React Native sends OkHttp's default `okhttp/<version>`.
const MOBILE_APP = /^(?:PublyApp|okhttp)\//i;

/** Reads the raw (untrusted, possibly empty) User-Agent of a session. Never
 * throws: anything it cannot place is `unknown`. */
export const describeUserAgent = (
	userAgent: string | null | undefined,
): DeviceDescription => {
	const ua = userAgent?.trim() ?? '';
	if (MOBILE_APP.test(ua)) {
		return { kind: 'app' };
	}
	const browser = BROWSERS.find(([, pattern]) => pattern.test(ua))?.[0];
	if (!browser) {
		return { kind: 'unknown' };
	}
	const system = SYSTEMS.find(([, pattern]) => pattern.test(ua));
	return {
		kind: 'browser',
		browser,
		os: system?.[0] ?? null,
		device: system?.[2] ?? 'unknown',
	};
};
