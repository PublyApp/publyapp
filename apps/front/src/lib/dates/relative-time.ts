const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

// Largest first: the first unit the elapsed time reaches.
const UNITS = [
	[DAY_MS, 'day'],
	[HOUR_MS, 'hour'],
	[MINUTE_MS, 'minute'],
] as const;

/** « 2 hours ago » / « il y a 2 heures » for a past instant, sentence-cased.
 * `null` under a minute (a clock skew into the future included): the caller
 * says « now » in its own words. */
export const formatRelativePast = (
	date: Date,
	now: Date,
	locale: string,
): string | null => {
	const elapsed = now.getTime() - date.getTime();
	if (elapsed < MINUTE_MS) {
		return null;
	}
	const [size, unit] = UNITS.find(([ms]) => elapsed >= ms) ?? UNITS[2];
	const value = Math.floor(elapsed / size);
	const text = new Intl.RelativeTimeFormat(locale, {
		numeric: 'always',
	}).format(-value, unit);
	return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
};
