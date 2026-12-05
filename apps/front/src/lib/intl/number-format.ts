/** Building an `Intl.NumberFormat` is slow, so keep one per (locale, options)
 * pair instead of rebuilding it per render or call. */
const formatters = new Map<string, Intl.NumberFormat>();

export const getCachedNumberFormat = (
	locale: string,
	options: Intl.NumberFormatOptions = {},
): Intl.NumberFormat => {
	const key = `${locale}:${JSON.stringify(options)}`;
	const cached = formatters.get(key);
	if (cached) {
		return cached;
	}

	const formatter = new Intl.NumberFormat(locale, options);
	formatters.set(key, formatter);
	return formatter;
};
