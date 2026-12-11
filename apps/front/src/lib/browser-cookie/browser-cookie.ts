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
