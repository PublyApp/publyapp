import {
	createStartHandler,
	defineHandlerCallback,
	defaultStreamHandler,
} from '@tanstack/react-start/server';

import {
	createBackendI18n,
	loadNamespacesStrict,
} from '@org/shared-ts/lib/i18n/backend';
import { GLOBAL_I18N_NAMESPACES } from '@org/shared-ts/lib/i18n/namespaces';
import type { SupportedLanguage } from '@org/shared-ts/lib/i18n/shared';
import { logger } from '@org/shared-ts/lib/logger';

import {
	captureBadRequest,
	classifyBadResponse,
} from './lib/analytics/analytics';
import { getPublicEnv, getServerEnv, isDevelopmentRuntime } from './lib/env';
import { negotiateLocale } from './lib/i18n/server';
import { applyCspHeaders } from './server/csp';
import { secureNext } from './server/security-headers';
import { seo } from './utils/seo';

type StreamHandlerContext = Parameters<typeof defaultStreamHandler>[0];

const isHtml = (response: Response): boolean => {
	const contentType = response.headers.get('content-type') ?? '';
	return contentType.toLowerCase().includes('text/html');
};

const getStreamHandlerResponse = (
	result: Awaited<ReturnType<typeof defaultStreamHandler>>,
): Response => {
	if (typeof result === 'object' && result !== null && 'response' in result) {
		return result.response as Response;
	}

	return result as Response;
};

const resolveLocaleFromRequest = (request: Request): SupportedLanguage => {
	return negotiateLocale(
		request.headers.get('cookie') ?? undefined,
		request.headers.get('accept-language'),
	);
};

export const escapeHtml = (value: string): string =>
	value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');

const renderMetaTag = (tag: {
	name?: string;
	property?: string;
	content: string;
}): string => {
	const key = tag.name ? `name="${tag.name}"` : `property="${tag.property}"`;
	return `<meta ${key} content="${escapeHtml(tag.content)}" />`;
};

const renderLinkTag = (link: {
	rel: string;
	href: string;
	hrefLang?: string;
}): string => {
	const attributes = [
		`rel="${escapeHtml(link.rel)}"`,
		`href="${escapeHtml(link.href)}"`,
		link.hrefLang ? `hreflang="${escapeHtml(link.hrefLang)}"` : '',
	]
		.filter(Boolean)
		.join(' ');

	return `<link ${attributes} />`;
};

export const isIndexableSeoRoute = (
	requestPath: string,
	status: number,
): boolean => {
	return (
		status >= 200 &&
		status < 300 &&
		(requestPath === '/' || requestPath === '/login')
	);
};

export type SeoTranslator = (key: string) => string;

export const resolveSeoTranslator = async (
	locale: SupportedLanguage,
): Promise<SeoTranslator> => {
	const instance = await createBackendI18n(locale);
	await loadNamespacesStrict(instance, GLOBAL_I18N_NAMESPACES);
	const t = instance.getFixedT(locale, 'common');
	return t;
};

export const injectSeoMarkup = (
	html: string,
	request: Request,
	locale: SupportedLanguage,
	seoAllowed: boolean,
	t: SeoTranslator,
): string => {
	const requestUrl = new URL(request.url);
	const requestPath = requestUrl.pathname;
	const isLogin = requestPath === '/login';
	const output = html;

	if (!output.includes('</head>')) {
		return output;
	}

	const origin = resolveOrigin(request);
	const canonical = `${origin}${requestPath}`;
	const metaTags: string[] = [];

	if (seoAllowed) {
		const payload = seo({
			title: isLogin
				? `${t('sign-in')} · ${t('seo-default-title')}`
				: t('seo-default-title'),
			description: isLogin
				? t('seo-login-description')
				: t('seo-home-description'),
			canonical,
			sitemap: `${origin}/sitemap.xml`,
			locale,
			image: `${origin}/images/social-share.png`,
		});

		metaTags.push(...payload.meta.map(renderMetaTag));
		metaTags.push(...payload.links.map(renderLinkTag));
	} else {
		metaTags.push('<meta name="robots" content="noindex, nofollow" />');
	}

	return output.replace('</head>', `${metaTags.join('\n')}\n</head>`);
};

const sendBadResponseCapture = (
	ctx: StreamHandlerContext,
	response: Response,
): void => {
	const disposition = classifyBadResponse(response.status);
	if (disposition === 'drop') {
		return;
	}

	void captureBadRequest({
		request: ctx.request,
		status: response.status,
		path: new URL(ctx.request.url).pathname,
		method: ctx.request.method,
		locale: resolveLocaleFromRequest(ctx.request),
	}).catch((error) => {
		const logContext = {
			error: `${error}`,
			path: new URL(ctx.request.url).pathname,
			status: response.status,
		};
		if (disposition === 'error') {
			logger.error('bad-request analytics capture failed', logContext);
			return;
		}

		logger.debug('bad-request analytics capture failed', logContext);
	});
};

export const validateRuntimeEnv = (): void => {
	getPublicEnv();
	const serverEnv = getServerEnv();
	if (
		serverEnv.nodeEnv === 'production' &&
		serverEnv.publicOrigin === undefined
	) {
		throw new Error(
			"PUBLIC_ORIGIN is required when NODE_ENV=production: without it the server trusts the client's Host header when building canonical and Open Graph URLs. Set PUBLIC_ORIGIN to the public https origin (for example https://app.publy.example), no trailing path.",
		);
	}
};

export const resolveOrigin = (request: Request): string => {
	const publicOrigin = getServerEnv().publicOrigin;
	const host = request.headers.get('host');
	if (host !== null && host !== undefined) {
		const protocol = request.headers.get('x-forwarded-proto') ?? 'https';
		const candidate = `${protocol}://${host}`;
		if (publicOrigin === undefined) {
			const nodeEnv = getServerEnv().nodeEnv;
			if (nodeEnv === 'production') {
				throw new Error(
					'PUBLIC_ORIGIN is required in production; resolveOrigin must not trust the Host header.',
				);
			}
			logger.warn(
				'resolveOrigin: PUBLIC_ORIGIN not set, falling back to request host (host-header injection risk)',
			);
			return candidate;
		}
		if (candidate !== publicOrigin) {
			logger.warn(
				`resolveOrigin: request host ${candidate} does not match PUBLIC_ORIGIN ${publicOrigin}; using configured origin`,
			);
		}
		return publicOrigin;
	}
	if (publicOrigin !== undefined) {
		return publicOrigin;
	}
	if (getServerEnv().nodeEnv === 'production') {
		throw new Error(
			'PUBLIC_ORIGIN is required in production; resolveOrigin must not trust the Host header.',
		);
	}
	logger.warn(
		'resolveOrigin: no host header and PUBLIC_ORIGIN not set, falling back to request URL origin',
	);
	const requestUrl = new URL(request.url);
	return requestUrl.origin;
};

const HEALTH_PATH = '/health';

/**
 * #2820: a request addressed to `www.` + the PUBLIC_ORIGIN host is the one alias
 * Dokploy also routes to the front. Answer it with a 308 (permanent, and it
 * keeps the method, so a POST stays a POST) to the same path and query on
 * PUBLIC_ORIGIN. Every other host (and `/health`) is left to the
 * normal flow, so the host-header guard in `resolveOrigin` is unchanged.
 */
export const redirectToCanonicalHost = (
	request: Request,
): Response | undefined => {
	const publicOrigin = getServerEnv().publicOrigin;
	const host = request.headers.get('host');
	if (publicOrigin === undefined || host === null) {
		return undefined;
	}
	const canonical = new URL(publicOrigin);
	if (
		canonical.host.startsWith('www.') ||
		host.toLowerCase() !== `www.${canonical.host}`
	) {
		return undefined;
	}
	const { pathname, search } = new URL(request.url);
	if (pathname === HEALTH_PATH) {
		return undefined;
	}
	return new Response(null, {
		status: 308,
		headers: { location: `${canonical.origin}${pathname}${search}` },
	});
};

/** Applied by the `server.ts` middleware, so SSR, server functions, static files and thrown errors all carry the security headers. */
export const secureResponse = (
	next: () => Promise<Response> | Response,
): Promise<Response> =>
	secureNext(next, isDevelopmentRuntime(), (error) => {
		logger.error('front request handler threw', {
			error: error instanceof Error ? error.message : String(error),
		});
	});

export default {
	fetch: createStartHandler(
		defineHandlerCallback(async (ctx: StreamHandlerContext) => {
			const nonce = ctx.router.options.ssr?.nonce;
			if (nonce === undefined || nonce === '') {
				throw new Error(
					'router was created without ssr.nonce; getRouter() must mint the CSP nonce',
				);
			}
			const locale = resolveLocaleFromRequest(ctx.request);

			applyCspHeaders(ctx.responseHeaders, nonce, isDevelopmentRuntime());

			const handlerResult = await defaultStreamHandler(ctx);
			const response = getStreamHandlerResponse(handlerResult);
			sendBadResponseCapture(ctx, response);

			if (!isHtml(response)) {
				return response;
			}

			const html = await response.text();
			const requestPath = new URL(ctx.request.url).pathname;
			const shouldInjectSeo = isIndexableSeoRoute(requestPath, response.status);
			const seoTranslator = await resolveSeoTranslator(locale);
			const updatedHtml = injectSeoMarkup(
				html,
				ctx.request,
				locale,
				shouldInjectSeo,
				seoTranslator,
			);
			const headers = new Headers(response.headers);

			headers.delete('content-encoding');
			headers.delete('content-length');

			return new Response(updatedHtml, {
				status: response.status,
				statusText: response.statusText,
				headers,
			});
		}),
	),
};
