/**
 * The single reader of `document.cookie`. Returns the raw cookie header
 * string, or `undefined` when there is no document (server runtime).
 */
export const readBrowserCookies = (): string | undefined => {
	if (typeof document === 'undefined') {
		return undefined;
	}

	return document.cookie;
};

/**
 * The single writer of `document.cookie`: a one-year, site-wide, same-site
 * `Lax` cookie (`Secure` on https). Returns whether the value reads back, so
 * a caller can keep an old copy until the write is known to have worked.
 */
export const writeBrowserCookie = (name: string, value: string): boolean => {
	if (typeof document === 'undefined') {
		return false;
	}

	const attributes = ['Path=/', 'Max-Age=31536000', 'SameSite=Lax'];
	if (location.protocol === 'https:') {
		attributes.push('Secure');
	}
	const pair = `${name}=${encodeURIComponent(value)}`;
	document.cookie = [pair, ...attributes].join('; ');

	return document.cookie.split('; ').includes(pair);
};
