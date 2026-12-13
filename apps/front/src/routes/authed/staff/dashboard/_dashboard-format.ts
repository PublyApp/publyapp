/**
 * The number formatting every dashboard card shares, and the unknown-value
 * convention. Pure functions, no JSX — a component file may only export
 * components (react-doctor `only-export-components`). Query state rendering
 * belongs to `QueryDisplay`, never to a dashboard-local ladder.
 */

import { getCachedNumberFormat } from '~/lib/intl/number-format';
import { formatDayMonth, formatShortDate } from '~/utils/format-time';

/** The unknown-value convention: a figure the API cannot source is « — ». */
export const UNKNOWN_VALUE = '—';

export const formatCount = (value: number, locale: string): string =>
	getCachedNumberFormat(locale).format(value);

/** A share of a total; « — » when the total is 0 (a 0-of-0 share is not 0 %). */
export const formatShare = (
	value: number,
	total: number,
	locale: string,
): string =>
	total <= 0
		? UNKNOWN_VALUE
		: getCachedNumberFormat(locale, {
				style: 'percent',
				maximumFractionDigits: 1,
			}).format(value / total);

/** « +12,5 % » — the KPI delta, always signed. */
const formatSignedPercent = (value: number, locale: string): string =>
	getCachedNumberFormat(locale, {
		style: 'percent',
		maximumFractionDigits: 1,
		signDisplay: 'always',
	}).format(value);

/** « 33,3 % » — a segment's share in the report table, exactly one decimal. */
export const formatPercentOneDecimal = (
	value: number,
	locale: string,
): string =>
	getCachedNumberFormat(locale, {
		style: 'percent',
		minimumFractionDigits: 1,
		maximumFractionDigits: 1,
	}).format(value);

/** « 22 sept. – 21 oct. 2026 » — the report period's resolved range, the way
 * the prototype's select shows it (day-month for the start, with the shared
 * year at the end). Both days are calendar days (`YYYY-MM-DD`) and are
 * formatted in UTC, like the charts: formatting a date-only string in the
 * viewer's zone would print the day before west of UTC (A-1). */
export const formatPeriodRange = (
	start: string,
	end: string,
	locale: string,
): string =>
	`${formatDayMonth(new Date(`${start}T00:00:00Z`), locale)} – ${formatShortDate(new Date(`${end}T00:00:00Z`), locale, { timeZone: 'UTC' })}`;

/** The sum of a dashboard series. `undefined` when the API served no point
 * at all — an empty window is unknown, not a real 0. */
export const seriesTotal = (
	points: ReadonlyArray<{ value?: number | null }> | null | undefined,
): number | undefined => {
	if (!points || points.length === 0) {
		return undefined;
	}
	let total = 0;
	for (const point of points) {
		total += point.value ?? 0;
	}
	return total;
};

/** The last point's value: the level a stock series (members, pending
 * invitations) ends the window on. `undefined` when the API served no point. */
export const seriesLastValue = (
	points: ReadonlyArray<{ value?: number | null }> | null | undefined,
): number | undefined => {
	if (!points || points.length === 0) {
		return undefined;
	}
	return points[points.length - 1]?.value ?? 0;
};

/** The change against the previous window, when both figures are known and
 * the previous one is not 0 (a percentage of 0 has no meaning). The flow
 * series feed it their window sums, the stock series their last values. */
export const seriesDelta = (
	current: number | undefined,
	previous: number | undefined,
	locale: string,
): { label: string; direction: 'up' | 'down' } | undefined =>
	current !== undefined && previous !== undefined && previous > 0
		? {
				label: formatSignedPercent((current - previous) / previous, locale),
				direction: current >= previous ? ('up' as const) : ('down' as const),
			}
		: undefined;

/** The API's daily points as the shared charts' labelled series. When the API
 * reports the first day its history is measured from (`recordedSince`), the
 * days before it are dropped: they are unknown, not a measured 0 (#2349). */
export const toSeriesPoints = (
	points:
		| ReadonlyArray<{ date?: string | null; value?: number | null }>
		| null
		| undefined,
	locale: string,
	since?: string | null,
): { label: string; value: number }[] => {
	const series: { label: string; value: number }[] = [];
	for (const point of points ?? []) {
		const date = point.date ?? '';
		if (since && date < since) {
			continue;
		}
		series.push({
			label: formatDayMonth(new Date(`${date}T12:00:00Z`), locale),
			value: point.value ?? 0,
		});
	}
	return series;
};

/** For each value, the sum of the values before it. Lets a chart place
 * consecutive segments without a running variable reassigned during render. */
export const precedingSums = (values: readonly number[]): number[] => {
	const sums: number[] = [];
	let running = 0;
	for (const value of values) {
		sums.push(running);
		running += value;
	}
	return sums;
};
