import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { logger } from '@org/shared-ts/lib/logger';

// Mock the env module so resolveOrigin works without a real runtime env
const mockGetServerEnv = vi.fn<() => Record<string, unknown>>();
const mockGetPublicEnv = vi.fn<() => Record<string, unknown>>();
vi.mock('./lib/env', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./lib/env')>();
	return {
		...actual,
		getServerEnv: () => mockGetServerEnv(),
		getPublicEnv: () => mockGetPublicEnv(),
	};
});

// Import after mock
const {
	escapeHtml,
	injectSeoMarkup,
	isIndexableSeoRoute,
	resolveSeoTranslator,
} = await import('./server');

// `vi.spyOn` takes the object and a string — no `logger.warn` in value position,
// so typescript/unbound-method has nothing to flag, and vitest keeps the spy
// identity intact. `vi.restoreAllMocks()` in afterEach puts the real method back.
beforeEach(() => {
	vi.clearAllMocks();
	vi.spyOn(logger, 'warn').mockImplementation(() => {});
	mockGetServerEnv.mockReturnValue({
		apiBaseUrl: 'http://localhost:5000',
		nodeEnv: 'production',
		publicOrigin: 'https://publyapp.test',
	});
});

afterEach(() => {
	vi.restoreAllMocks();
});

// This handler injects request-origin/locale-derived values into raw HTML —
// the one code path in the app where that happens (r3-shell-F10) — so its
// escaping and nonce plumbing need direct coverage, not just e2e smoke.
describe('escapeHtml', () => {
	test('escapes the five HTML-significant characters', () => {
		expect(escapeHtml(`<script>alert('x')</script> & "quoted"`)).toBe(
			'&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt; &amp; &quot;quoted&quot;',
		);
	});
});

describe('isIndexableSeoRoute', () => {
	test('allows only / and /login, and only on a 2xx status', () => {
		expect(isIndexableSeoRoute('/', 200)).toBe(true);
		expect(isIndexableSeoRoute('/login', 200)).toBe(true);
		expect(isIndexableSeoRoute('/staff/staff-users', 200)).toBe(false);
		expect(isIndexableSeoRoute('/', 404)).toBe(false);
		expect(isIndexableSeoRoute('/', 500)).toBe(false);
	});
});

// shell-r6-F1: SEO metadata remains locale-aware everywhere a document is
// rendered. The React shell owns the document title so it survives hydration;
// this handler owns only string-injected SEO metadata.
describe('injectSeoMarkup / resolveSeoTranslator (shell-r6-F1)', () => {
	const html = '<html><head></head><body></body></html>';
	const request = (path: string) => new Request(`https://publyapp.test${path}`);
	const htmlWithHead = (title: string) =>
		`<html><head><title>${title}</title><meta name="csp-nonce" content="nonce" /></head><body></body></html>`;

	test('does not inject React-owned title or CSP nonce into raw HTML', async () => {
		const t = await resolveSeoTranslator('en');
		const output = injectSeoMarkup(html, request('/'), 'en', true, t);

		expect(output).not.toContain('<title>');
		expect(output).not.toContain('name="csp-nonce"');
	});

	test('home route gets PublyApp-branded SEO metadata in English', async () => {
		const t = await resolveSeoTranslator('en');
		const output = injectSeoMarkup(
			htmlWithHead('PublyApp'),
			request('/'),
			'en',
			true,
			t,
		);

		expect(output).toContain('<title>PublyApp</title>');
		expect(output.match(/name="csp-nonce"/g)).toHaveLength(1);
		expect(output).toContain(
			'content="PublyApp keeps your whole team and every channel moving together',
		);
		expect(output).toContain(
			'<meta name="twitter:title" content="PublyApp" />',
		);
		expect(output).toContain('<meta property="og:title" content="PublyApp" />');
	});

	test('home route gets PublyApp-branded SEO metadata in French', async () => {
		const t = await resolveSeoTranslator('fr');
		const output = injectSeoMarkup(
			htmlWithHead('PublyApp'),
			request('/'),
			'fr',
			true,
			t,
		);

		expect(output).toContain('<title>PublyApp</title>');
		expect(output).toContain(
			'content="PublyApp permet à toute votre équipe et à chaque canal d&#39;avancer ensemble',
		);
		expect(output).toContain(
			'<meta name="twitter:title" content="PublyApp" />',
		);
		expect(output).toContain('<meta property="og:title" content="PublyApp" />');
	});

	test('login route gets PublyApp-branded, localized SEO metadata', async () => {
		const en = await resolveSeoTranslator('en');
		const enOutput = injectSeoMarkup(
			htmlWithHead('Sign in · PublyApp'),
			request('/login'),
			'en',
			true,
			en,
		);
		expect(enOutput).toContain('<title>Sign in · PublyApp</title>');
		expect(enOutput).toContain(
			'content="Sign in to your PublyApp workspace to get started."',
		);
		expect(enOutput).toContain(
			'<meta name="twitter:title" content="Sign in · PublyApp" />',
		);
		expect(enOutput).toContain(
			'<meta property="og:title" content="Sign in · PublyApp" />',
		);

		const fr = await resolveSeoTranslator('fr');
		const frOutput = injectSeoMarkup(
			htmlWithHead('Se connecter · PublyApp'),
			request('/login'),
			'fr',
			true,
			fr,
		);
		expect(frOutput).toContain('<title>Se connecter · PublyApp</title>');
		expect(frOutput).toContain(
			'<meta name="twitter:title" content="Se connecter · PublyApp" />',
		);
		expect(frOutput).toContain(
			'<meta property="og:title" content="Se connecter · PublyApp" />',
		);
	});

	test('every non-indexable (authenticated) route leaves title ownership to React', async () => {
		const t = await resolveSeoTranslator('en');
		const output = injectSeoMarkup(
			htmlWithHead('PublyApp'),
			request('/staff/staff-users'),
			'en',
			false,
			t,
		);

		expect(output).toContain('<title>PublyApp</title>');
	});
});
