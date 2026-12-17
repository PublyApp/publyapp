import { describe, expect, test, vi } from 'vitest';

import {
	applySecurityHeaders,
	secureNext,
	withSecurityHeaders,
} from './security-headers';

describe('applySecurityHeaders', () => {
	test('sets the full helmet-equivalent set outside development', () => {
		const headers = new Headers();

		applySecurityHeaders(headers, false);

		expect(headers.get('Strict-Transport-Security')).toBe(
			'max-age=31536000; includeSubDomains',
		);
		expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
		expect(headers.get('Referrer-Policy')).toBe(
			'strict-origin-when-cross-origin',
		);
		expect(headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
		expect(headers.get('Cross-Origin-Resource-Policy')).toBe('same-site');
		expect(headers.get('X-Frame-Options')).toBe('DENY');
		expect(headers.get('Origin-Agent-Cluster')).toBe('?1');
		expect(headers.get('X-DNS-Prefetch-Control')).toBe('off');
		expect(headers.get('X-Permitted-Cross-Domain-Policies')).toBe('none');
		expect(headers.get('Permissions-Policy')).toBe(
			'camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=(), serial=(), hid=(), bluetooth=(), accelerometer=(), gyroscope=(), magnetometer=()',
		);
		expect(headers.has('X-XSS-Protection')).toBe(false);
	});

	test('never sends HSTS in local development', () => {
		const headers = new Headers();

		applySecurityHeaders(headers, true);

		expect(headers.has('Strict-Transport-Security')).toBe(false);
		expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
	});

	test('removes X-Powered-By', () => {
		const headers = new Headers({ 'X-Powered-By': 'Express' });

		applySecurityHeaders(headers, false);

		expect(headers.has('X-Powered-By')).toBe(false);
	});
});

describe('withSecurityHeaders', () => {
	test('sets the headers in place on a mutable response, without copying it', () => {
		const response = new Response('hello');

		const secured = withSecurityHeaders(response, false);

		expect(secured).toBe(response);
		expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
	});

	test('copies a response whose headers are immutable, keeping status, location and other headers', () => {
		const response = Response.redirect('https://publyapp.test/login', 302);

		const secured = withSecurityHeaders(response, false);

		expect(secured.status).toBe(302);
		expect(secured.headers.get('Location')).toBe('https://publyapp.test/login');
		expect(secured.headers.get('X-Content-Type-Options')).toBe('nosniff');
	});

	test('keeps the body and content-type of a mutable response', async () => {
		const secured = withSecurityHeaders(
			new Response('hello', { headers: { 'content-type': 'text/plain' } }),
			false,
		);

		expect(await secured.text()).toBe('hello');
		expect(secured.headers.get('content-type')).toBe('text/plain');
		expect(secured.headers.get('Strict-Transport-Security')).toContain(
			'max-age=31536000',
		);
	});
});

describe('secureNext', () => {
	test('secures the response of the chain', async () => {
		const secured = await secureNext(
			async () => new Response('ok'),
			false,
			() => undefined,
		);

		expect(await secured.text()).toBe('ok');
		expect(secured.headers.get('X-Frame-Options')).toBe('DENY');
	});

	test('turns a thrown error into a secured 500 and reports it', async () => {
		const failure = new Error('boom');
		const onError = vi.fn<(error: unknown) => void>();

		const secured = await secureNext(
			async () => {
				throw failure;
			},
			false,
			onError,
		);

		expect(secured.status).toBe(500);
		expect(onError).toHaveBeenCalledWith(failure);
		expect(secured.headers.get('X-Content-Type-Options')).toBe('nosniff');
		expect(secured.headers.get('Strict-Transport-Security')).toContain(
			'max-age=31536000',
		);
	});
});
