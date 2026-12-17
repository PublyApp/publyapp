/**
 * The response headers helmet used to set, owned by the app (the proxy is not
 * trusted to add them). One policy with the API's `SecurityHeadersExtensions`
 * where they overlap: same X-Frame-Options, nosniff, Referrer-Policy and HSTS
 * values. The front differs on purpose for COOP (it serves HTML documents) and
 * CORP (`same-site`, not the API's `cross-origin`, so the apex and `www` hosts
 * can still load each other's assets).
 *
 * Pattern: a single declarative policy table (open/closed: a new header is one
 * entry) applied by one function.
 */

const ONE_YEAR_SECONDS = 31_536_000;

const ALWAYS_ON_HEADERS: ReadonlyArray<readonly [string, string]> = [
	['X-Content-Type-Options', 'nosniff'],
	['Referrer-Policy', 'strict-origin-when-cross-origin'],
	// Same-origin: OAuth connect flows are full-page redirects, not popups.
	['Cross-Origin-Opener-Policy', 'same-origin'],
	['Cross-Origin-Resource-Policy', 'same-site'],
	// Legacy twin of the CSP `frame-ancestors 'none'`.
	['X-Frame-Options', 'DENY'],
	['Origin-Agent-Cluster', '?1'],
	['X-DNS-Prefetch-Control', 'off'],
	['X-Permitted-Cross-Domain-Policies', 'none'],
	// The front uses none of these features (checked: no media capture, geolocation,
	// payment, USB or screen capture). Clipboard writes stay allowed (copy buttons).
	[
		'Permissions-Policy',
		'camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=(), serial=(), hid=(), bluetooth=(), accelerometer=(), gyroscope=(), magnetometer=()',
	],
];

const HSTS_VALUE = `max-age=${ONE_YEAR_SECONDS}; includeSubDomains`;

export const applySecurityHeaders = (
	headers: Headers,
	isDevelopment: boolean,
): void => {
	for (const [name, value] of ALWAYS_ON_HEADERS) {
		headers.set(name, value);
	}
	if (!isDevelopment) {
		headers.set('Strict-Transport-Security', HSTS_VALUE);
	}
	headers.delete('X-Powered-By');
};

/**
 * Sets the headers on the response in place (keeps srvx's fast path for static
 * file streams). Only a response with immutable headers (`fetch`,
 * `Response.redirect`) is copied.
 */
export const withSecurityHeaders = (
	response: Response,
	isDevelopment: boolean,
): Response => {
	try {
		applySecurityHeaders(response.headers, isDevelopment);
		return response;
	} catch {
		const headers = new Headers(response.headers);
		applySecurityHeaders(headers, isDevelopment);
		return new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers,
		});
	}
};

/**
 * Runs the rest of the middleware chain and secures its response. A thrown
 * handler error becomes a secured 500, so no response leaves without headers.
 */
export const secureNext = async (
	next: () => Promise<Response> | Response,
	isDevelopment: boolean,
	onError: (error: unknown) => void,
): Promise<Response> => {
	try {
		return withSecurityHeaders(await next(), isDevelopment);
	} catch (error) {
		onError(error);
		return withSecurityHeaders(
			new Response('Internal Server Error', { status: 500 }),
			isDevelopment,
		);
	}
};
