import { expect, test } from 'vitest';

import { createCSPHeader, getUnifiedCSPConfig } from './csp';

test('adds configured API origins to connect-src', () => {
	const apiOrigin = 'http://api.front.localhost:5000';

	const header = createCSPHeader({
		nonce: 'test-nonce',
		additionalConnectSrc: [apiOrigin],
	});
	const helmetDirectives = getUnifiedCSPConfig({
		nonce: 'test-nonce',
		reportOnly: false,
		additionalConnectSrc: [apiOrigin],
	}).helmetConfig.directives;

	expect(header).toContain(`connect-src 'self'`);
	expect(header).toContain(apiOrigin);
	expect(Array.from(helmetDirectives['connect-src'] ?? [])).toContain(
		apiOrigin,
	);
});

test('does not duplicate configured API origins in connect-src', () => {
	const apiOrigin = 'http://localhost:5000';

	const connectSrc = Array.from(
		createCSPHeader({
			isDevelopment: true,
			nonce: 'test-nonce',
			additionalConnectSrc: [apiOrigin],
		})
			.split('; ')
			.find((directive) => directive.startsWith('connect-src '))
			?.split(' ') ?? [],
	);
	const matches = connectSrc.filter((value) => value === apiOrigin);

	expect(matches).toHaveLength(1);
});

const imgSrcOf = (options: Parameters<typeof createCSPHeader>[0]) =>
	createCSPHeader(options)
		.split('; ')
		.find((directive) => directive.startsWith('img-src '));

test('allows a plain-http API origin in img-src, and only that origin', () => {
	expect(
		imgSrcOf({
			nonce: 'n',
			additionalConnectSrc: ['http://api.front.localhost:5000'],
		}),
	).toBe("img-src 'self' data: blob: https: http://api.front.localhost:5000");
});

test('keeps img-src byte for byte when the API origin is https', () => {
	const withApi = createCSPHeader({
		nonce: 'n',
		additionalConnectSrc: ['https://api.publyapp.com'],
	});
	const withoutApi = createCSPHeader({ nonce: 'n' });

	expect(
		imgSrcOf({
			nonce: 'n',
			additionalConnectSrc: ['https://api.publyapp.com'],
		}),
	).toBe("img-src 'self' data: blob: https:");
	expect(withApi.replace(' https://api.publyapp.com', '')).toBe(withoutApi);
});

test('allows the local API origin in img-src in development', () => {
	expect(imgSrcOf({ isDevelopment: true, nonce: 'n' })).toBe(
		"img-src 'self' data: blob: https: http://localhost:5000",
	);
});
