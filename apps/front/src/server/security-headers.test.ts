import { describe, expect, test } from 'vitest';

import { applySecurityHeaders, withSecurityHeaders } from './security-headers';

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
	test('adds the headers to an immutable response and keeps status, body and other headers', async () => {
		const response = Response.redirect('https://publyapp.test/login', 302);

		const secured = withSecurityHeaders(response, false);

		expect(secured.status).toBe(302);
		expect(secured.headers.get('Location')).toBe('https://publyapp.test/login');
		expect(secured.headers.get('X-Content-Type-Options')).toBe('nosniff');
	});

	test('keeps the body of a normal response', async () => {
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
