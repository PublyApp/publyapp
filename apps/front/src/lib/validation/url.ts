/** Mirrors the server's `MustBePatchFieldUrl`/create-body URL check: an
 * absolute http(s) URL, not a bare hostname or relative path. */
export const isAbsoluteHttpUrl = (value: string): boolean => {
	try {
		const url = new URL(value);
		return url.protocol === 'http:' || url.protocol === 'https:';
	} catch {
		return false;
	}
};
