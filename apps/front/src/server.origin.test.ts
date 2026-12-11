import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { logger } from '@org/shared-ts/lib/logger';

// Mock the env module so we can control PUBLIC_ORIGIN per test
const mockGetServerEnv = vi.fn<typeof import('./lib/env').getServerEnv>();
const mockGetPublicEnv = vi.fn<typeof import('./lib/env').getPublicEnv>();
vi.mock('./lib/env', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./lib/env')>();
	return {
		...actual,
		getServerEnv: () => mockGetServerEnv(),
		getPublicEnv: () => mockGetPublicEnv(),
	};
});

// Import after mock
const { redirectToCanonicalHost, resolveOrigin, validateRuntimeEnv } =
	await import('./server');

// `vi.spyOn` takes the object and a string — no `logger.warn` in value position,
// so typescript/unbound-method has nothing to flag, and vitest keeps the spy
// identity intact. `vi.restoreAllMocks()` in afterEach puts the real method back.
let warnSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	vi.clearAllMocks();
	warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('resolveOrigin — host-header injection guard (A1/A5)', () => {
	describe('Production refuses to trust a forged Host header', () => {
		test('without PUBLIC_ORIGIN, resolveOrigin throws instead of trusting the forged Host header', () => {
			mockGetServerEnv.mockReturnValue({
				apiBaseUrl: 'http://localhost:5000',
				nodeEnv: 'production',
				publicOrigin: undefined,
			});

			const request = new Request('http://internal:3000/', {
				headers: { host: 'evil.example.com' },
			});

			// Must NOT return the forged host — must throw
			expect(() => resolveOrigin(request)).toThrow(
				'PUBLIC_ORIGIN is required in production; resolveOrigin must not trust the Host header.',
			);
		});

		test('without PUBLIC_ORIGIN and no Host header, resolveOrigin throws', () => {
			mockGetServerEnv.mockReturnValue({
				apiBaseUrl: 'http://localhost:5000',
				nodeEnv: 'production',
				publicOrigin: undefined,
			});

			const request = new Request('http://internal:3000/');
			const headers = new Headers(request.headers);
			headers.delete('host');
			const requestWithoutHost = new Request('http://internal:3000/', {
				headers,
			});

			expect(() => resolveOrigin(requestWithoutHost)).toThrow(
				'PUBLIC_ORIGIN is required in production; resolveOrigin must not trust the Host header.',
			);
		});

		test('validateRuntimeEnv throws at startup when PUBLIC_ORIGIN is absent in production', () => {
			mockGetPublicEnv.mockReturnValue({
				apiBaseUrl: 'http://localhost:5000',
			});
			mockGetServerEnv.mockReturnValue({
				apiBaseUrl: 'http://localhost:5000',
				nodeEnv: 'production',
				publicOrigin: undefined,
			});

			expect(() => validateRuntimeEnv()).toThrow(
				"PUBLIC_ORIGIN is required when NODE_ENV=production: without it the server trusts the client's Host header when building canonical and Open Graph URLs. Set PUBLIC_ORIGIN to the public https origin (for example https://app.publy.example), no trailing path.",
			);
		});
	});

	describe('A1 — forged Host header must not poison origin', () => {
		test('GREEN: with PUBLIC_ORIGIN set, a forged Host header is rejected and the configured origin is used', () => {
			mockGetServerEnv.mockReturnValue({
				apiBaseUrl: 'http://localhost:5000',
				nodeEnv: 'production',
				publicOrigin: 'https://publyapp.com',
			});

			const request = new Request('http://internal:3000/', {
				headers: { host: 'evil.example.com' },
			});

			const origin = resolveOrigin(request);

			// Must NOT return the forged host — must return the configured origin
			expect(origin).toBe('https://publyapp.com');
			// The mismatch is logged
			expect(warnSpy).toHaveBeenCalledWith(
				'resolveOrigin: request host https://evil.example.com does not match PUBLIC_ORIGIN https://publyapp.com; using configured origin',
			);
		});

		test('GREEN: with PUBLIC_ORIGIN set, a matching Host header is accepted', () => {
			mockGetServerEnv.mockReturnValue({
				apiBaseUrl: 'http://localhost:5000',
				nodeEnv: 'production',
				publicOrigin: 'https://publyapp.com',
			});

			const request = new Request('http://internal:3000/', {
				headers: { host: 'publyapp.com' },
			});

			const origin = resolveOrigin(request);

			expect(origin).toBe('https://publyapp.com');
			expect(warnSpy).not.toHaveBeenCalled();
		});

		test('GREEN: with PUBLIC_ORIGIN set and no Host header, configured origin is used', () => {
			mockGetServerEnv.mockReturnValue({
				apiBaseUrl: 'http://localhost:5000',
				nodeEnv: 'production',
				publicOrigin: 'https://publyapp.com',
			});

			const request = new Request('http://internal:3000/');
			const headers = new Headers(request.headers);
			headers.delete('host');
			const requestWithoutHost = new Request('http://internal:3000/', {
				headers,
			});

			const origin = resolveOrigin(requestWithoutHost);

			expect(origin).toBe('https://publyapp.com');
			expect(warnSpy).not.toHaveBeenCalled();
		});
	});

	describe('A5 — development fallback to request host is allowed with a warning', () => {
		test('in development only, without PUBLIC_ORIGIN, a forged Host header is trusted and a warning is logged', () => {
			mockGetServerEnv.mockReturnValue({
				apiBaseUrl: 'http://localhost:5000',
				nodeEnv: 'development',
				publicOrigin: undefined,
			});

			const request = new Request('http://internal:3000/', {
				headers: { host: 'evil.example.com' },
			});

			const origin = resolveOrigin(request);

			// In development, the fallback to the request host is acceptable
			expect(origin).toBe('https://evil.example.com');
			expect(warnSpy).toHaveBeenCalledWith(
				'resolveOrigin: PUBLIC_ORIGIN not set, falling back to request host (host-header injection risk)',
			);
		});

		test('in development only, without PUBLIC_ORIGIN and no Host header, falls back to request URL origin with warning', () => {
			mockGetServerEnv.mockReturnValue({
				apiBaseUrl: 'http://localhost:5000',
				nodeEnv: 'development',
				publicOrigin: undefined,
			});

			const request = new Request('http://internal:3000/');
			const headers = new Headers(request.headers);
			headers.delete('host');
			const requestWithoutHost = new Request('http://internal:3000/', {
				headers,
			});

			const origin = resolveOrigin(requestWithoutHost);

			// Falls back to request URL origin
			expect(origin).toBe('http://internal:3000');
			expect(warnSpy).toHaveBeenCalledWith(
				'resolveOrigin: no host header and PUBLIC_ORIGIN not set, falling back to request URL origin',
			);
		});

		test('in development, validateRuntimeEnv does not throw when PUBLIC_ORIGIN is absent', () => {
			mockGetPublicEnv.mockReturnValue({
				apiBaseUrl: 'http://localhost:5000',
			});
			mockGetServerEnv.mockReturnValue({
				apiBaseUrl: 'http://localhost:5000',
				nodeEnv: 'development',
				publicOrigin: undefined,
			});

			expect(() => validateRuntimeEnv()).not.toThrow();
		});
	});
});

describe('redirectToCanonicalHost (#2820)', () => {
	const withOrigin = (publicOrigin: string | undefined): void => {
		mockGetServerEnv.mockReturnValue({
			apiBaseUrl: 'http://localhost:5000',
			nodeEnv: 'production',
			publicOrigin,
		});
	};
	const req = (url: string, host: string): Request =>
		new Request(url, { headers: { host } });

	test('301 to PUBLIC_ORIGIN keeping path and query', () => {
		withOrigin('https://publyapp.com');
		const response = redirectToCanonicalHost(
			req('http://internal:3000/login?next=%2Fa&x=1', 'www.publyapp.com'),
		);
		expect(response?.status).toBe(301);
		expect(response?.headers.get('location')).toBe(
			'https://publyapp.com/login?next=%2Fa&x=1',
		);
	});

	test('/health is never redirected', () => {
		withOrigin('https://publyapp.com');
		expect(
			redirectToCanonicalHost(
				req('http://internal:3000/health', 'www.publyapp.com'),
			),
		).toBeUndefined();
	});

	test('the container health check on 127.0.0.1 is not redirected', () => {
		withOrigin('https://publyapp.com');
		expect(
			redirectToCanonicalHost(
				req('http://127.0.0.1:3000/health', '127.0.0.1:3000'),
			),
		).toBeUndefined();
	});

	test('another host is not redirected and the guard still uses the configured origin', () => {
		withOrigin('https://publyapp.com');
		const request = req('http://internal:3000/', 'www.evil.example');
		expect(redirectToCanonicalHost(request)).toBeUndefined();
		expect(resolveOrigin(request)).toBe('https://publyapp.com');
		expect(warnSpy).toHaveBeenCalledWith(
			'resolveOrigin: request host https://www.evil.example does not match PUBLIC_ORIGIN https://publyapp.com; using configured origin',
		);
	});

	test('no redirect without PUBLIC_ORIGIN', () => {
		withOrigin(undefined);
		expect(
			redirectToCanonicalHost(req('http://internal:3000/', 'www.publyapp.com')),
		).toBeUndefined();
	});

	test('no redirect when PUBLIC_ORIGIN is itself www', () => {
		withOrigin('https://www.publyapp.com');
		expect(
			redirectToCanonicalHost(req('http://internal:3000/', 'www.publyapp.com')),
		).toBeUndefined();
	});
});
