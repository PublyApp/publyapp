const EM_DASH = '—';

type DateValue = Date | null | undefined;
type DateInput = Date | string | null | undefined;

export type FormatTimeOptions = {
	timeZone?: string | null;
};

export type FormatDateTimeOptions = FormatTimeOptions & {
	weekday?: 'short';
};

const isValidDate = (value: DateValue): value is Date =>
	value instanceof Date && !Number.isNaN(value.valueOf());

const toDate = (value: DateInput): Date | null => {
	if (value instanceof Date) {
		return isValidDate(value) ? value : null;
	}

	if (typeof value === 'string') {
		const date = new Date(value);
		return isValidDate(date) ? date : null;
	}

	return null;
};

const formatDate = (
	value: DateValue,
	locale: string,
	options: Intl.DateTimeFormatOptions,
	timeZone: string | null | undefined,
): string => {
	if (!isValidDate(value) || timeZone === null) {
		return EM_DASH;
	}

	try {
		return new Intl.DateTimeFormat(locale, {
			...options,
			timeZone,
		}).format(value);
	} catch {
		return EM_DASH;
	}
};

const DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
	dateStyle: 'medium',
	timeStyle: 'short',
};

const WEEKDAY_DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
	weekday: 'short',
	year: 'numeric',
	month: 'short',
	day: 'numeric',
	hour: 'numeric',
	minute: '2-digit',
};

const CALENDAR_DAY_OPTIONS: Intl.DateTimeFormatOptions = {
	weekday: 'short',
	year: 'numeric',
	month: 'short',
	day: 'numeric',
};

const SHORT_DATE_OPTIONS: Intl.DateTimeFormatOptions = {
	dateStyle: 'medium',
};

/** « 24/10/2026 » — the compact numeric day used in list cells (§4.1). */
const NUMERIC_DAY_OPTIONS: Intl.DateTimeFormatOptions = {
	day: '2-digit',
	month: '2-digit',
	year: 'numeric',
};

const MONTH_YEAR_OPTIONS: Intl.DateTimeFormatOptions = {
	month: 'short',
	year: 'numeric',
};

const LONG_WEEKDAY_DATE_OPTIONS: Intl.DateTimeFormatOptions = {
	weekday: 'long',
	day: 'numeric',
	month: 'long',
};

const TIME_OF_DAY_OPTIONS: Intl.DateTimeFormatOptions = {
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23',
};

export const formatDateTime = (
	value: DateValue,
	locale: string,
	options?: FormatDateTimeOptions,
): string =>
	formatDate(
		value,
		locale,
		options?.weekday === 'short'
			? WEEKDAY_DATE_TIME_OPTIONS
			: DATE_TIME_OPTIONS,
		options?.timeZone,
	);

export const formatShortDate = (
	value: DateValue,
	locale: string,
	options?: FormatTimeOptions,
): string => formatDate(value, locale, SHORT_DATE_OPTIONS, options?.timeZone);

export const formatNumericDay = (
	value: DateValue,
	locale: string,
	options?: FormatTimeOptions,
): string => formatDate(value, locale, NUMERIC_DAY_OPTIONS, options?.timeZone);

export const formatMonthYear = (
	value: DateValue,
	locale: string,
	options?: FormatTimeOptions,
): string => formatDate(value, locale, MONTH_YEAR_OPTIONS, options?.timeZone);

/** « dimanche 25 octobre » — the shared history's spelled-out day heading. */
export const formatLongWeekdayDate = (
	value: DateValue,
	locale: string,
	options?: FormatTimeOptions,
): string =>
	formatDate(value, locale, LONG_WEEKDAY_DATE_OPTIONS, options?.timeZone);

/** « 07:02 » — a 24-hour clock time. */
export const formatTimeOfDay = (
	value: DateValue,
	locale: string,
	options?: FormatTimeOptions,
): string => formatDate(value, locale, TIME_OF_DAY_OPTIONS, options?.timeZone);

export type RelativeTimeParts = {
	key: 'minutes-ago' | 'hours-ago' | 'days-ago' | 'months-ago' | 'years-ago';
	count: number;
};

/** Coarse "x ago" magnitude for stat-card secondary rows. */
export const getRelativeTimeParts = (
	value: DateValue,
	now: Date = new Date(),
): RelativeTimeParts | null => {
	if (!isValidDate(value)) {
		return null;
	}

	const diffMs = Math.max(now.getTime() - value.getTime(), 0);
	const minutes = Math.floor(diffMs / 60_000);
	if (minutes < 60) {
		return { key: 'minutes-ago', count: Math.max(minutes, 1) };
	}

	const hours = Math.floor(minutes / 60);
	if (hours < 24) {
		return { key: 'hours-ago', count: hours };
	}

	const days = Math.floor(hours / 24);
	if (days < 30) {
		return { key: 'days-ago', count: days };
	}

	const months = Math.floor(days / 30);
	if (months < 12) {
		return { key: 'months-ago', count: months };
	}

	const years = Math.floor(months / 12);
	return { key: 'years-ago', count: years };
};

const RELATIVE_INTL_UNITS = {
	'minutes-ago': 'minute',
	'hours-ago': 'hour',
	'days-ago': 'day',
	'months-ago': 'month',
	'years-ago': 'year',
} as const satisfies Record<
	RelativeTimeParts['key'],
	Intl.RelativeTimeFormatUnit
>;

/** « 2 hours ago » / « Il y a 2 heures » in the UI locale, sentence-cased, on
 * the shared `getRelativeTimeParts` magnitude. `null` under a minute (or for an
 * invalid date): the caller says « now » in its own words. */
export const formatRelativePast = (
	value: Date,
	now: Date,
	locale: string,
): string | null => {
	const parts = getRelativeTimeParts(value, now);
	if (!parts || now.getTime() - value.getTime() < 60_000) {
		return null;
	}
	const text = new Intl.RelativeTimeFormat(locale, {
		numeric: 'always',
	}).format(-parts.count, RELATIVE_INTL_UNITS[parts.key]);
	return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
};

/** Formats an instant with a weekday in an IANA zone using the UI locale. */
export const formatInZone = (
	value: DateInput,
	timeZone: string | null | undefined,
	language: string,
): string => {
	const date = toDate(value);
	return formatDate(date, language, WEEKDAY_DATE_TIME_OPTIONS, timeZone);
};

/** The calendar day of an instant in an IANA zone, as « 2027-01-12 ». */
export const formatDayKey = (value: Date, timeZone: string): string =>
	new Intl.DateTimeFormat('en-CA', { timeZone }).format(value);

/** The viewer's IANA time zone: the zone a schedule is created in. Read on
 * each call, so a zone change during the session is honoured. Falls back to
 * UTC when the platform exposes none. */
export const getBrowserTimeZone = (): string =>
	Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

const MONTH_SHORT_OPTIONS: Intl.DateTimeFormatOptions = {
	month: 'short',
};

const WEEKDAY_SHORT_OPTIONS: Intl.DateTimeFormatOptions = {
	weekday: 'short',
};

const DAY_MONTH_OPTIONS: Intl.DateTimeFormatOptions = {
	day: 'numeric',
	month: 'short',
};

/** Formats a calendar day in UTC using the UI locale. */
export const formatCalendarDay = (value: DateInput, language: string): string =>
	formatDate(toDate(value), language, CALENDAR_DAY_OPTIONS, 'UTC');

/** « oct. » — the short month label for chart column headers. */
export const formatMonthShort = (value: DateValue, locale: string): string =>
	formatDate(value, locale, MONTH_SHORT_OPTIONS, 'UTC');

/** « lun. » — the short weekday label for chart row headers. */
export const formatWeekdayShort = (value: DateValue, locale: string): string =>
	formatDate(value, locale, WEEKDAY_SHORT_OPTIONS, 'UTC');

/** « 9 oct. » — the day+month label for series points and period starts. */
export const formatDayMonth = (value: DateValue, locale: string): string =>
	formatDate(value, locale, DAY_MONTH_OPTIONS, 'UTC');
