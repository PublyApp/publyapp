import { getLocalizedFailureMessage } from '~/lib/i18n/localized-failure-message';
import type { useResponseMessageTranslator } from '~/lib/i18n/use-response-message-translator';
import type { AggregatorAccountRow } from '~/lib/query/aggregators';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

import { providerLabel } from './_provider-label';

type Translate = (key: string, options?: Record<string, unknown>) => string;

const UNREACHABLE_KEY = 'provider-unreachable';
const AGGREGATOR_KEYS: ReadonlySet<string> = new Set([
	'aggregator-key-refused',
	UNREACHABLE_KEY,
]);

const failureKey = (error: unknown): string | undefined => {
	const failure = toApiFailure(error);

	return failure.kind === 'problem' ? failure.translationKey : undefined;
};

/** The API's own aggregator answers (key refused, aggregator unreachable) are
 * the only listing failures worded here; anything else (offline, 403, 500)
 * keeps the shared, translated error. */
export const isAggregatorFailure = (error: unknown): boolean =>
	AGGREGATOR_KEYS.has(failureKey(error) ?? '');

/** The sentence for a listing that failed because of the aggregator. */
export const aggregatorFailureText = (
	error: unknown,
	name: string,
	t: Translate,
	translate: ReturnType<typeof useResponseMessageTranslator>,
): string =>
	failureKey(error) === UNREACHABLE_KEY
		? t('common:aggregator-accounts-unreachable', { name })
		: getLocalizedFailureMessage(toApiFailure(error), {
				translate,
				fallback: t('common:an-error-occurred'),
			});

const STATE_BY_FAILURE: ReadonlyMap<string, string> = new Map([
	['aggregator_needs_reconnection', 'settings:aggregator-state-reconnect'],
	['aggregator_cannot_post', 'settings:aggregator-state-cannot-post'],
]);

/** The one line under an account: its network, then its state in two or three
 * words (already imported, not possible yet, to reconnect, cannot publish). */
export const accountDetail = (
	row: AggregatorAccountRow,
	t: Translate,
): string => {
	let state: string | undefined;
	if (row.alreadyImported) {
		state = 'settings:aggregator-state-imported';
	} else if (!row.supported) {
		state = 'settings:aggregator-state-unsupported';
	} else {
		state = STATE_BY_FAILURE.get(row.failureReason ?? '');
	}

	return [providerLabel(row.provider, t), state && t(state)]
		.filter(Boolean)
		.join(' · ');
};

/** True when one of the chosen accounts (an item of the confirmation) is one the person should know about. */
export const needsCare = (
	problemIds: ReadonlySet<string>,
	items?: readonly { id: string }[],
): boolean => items?.some((item) => problemIds.has(item.id)) ?? false;

/** A problem the person should know before importing: to reconnect, or cannot publish. */
export const hasPublishProblem = (row: AggregatorAccountRow): boolean =>
	STATE_BY_FAILURE.has(row.failureReason ?? '');

/** Two accounts can share a handle and a network, and the aggregator gives
 * nothing else to tell them apart: the end of their id does. */
export const namesOf = (rows: AggregatorAccountRow[]) => {
	const seen = new Map<string, number>();
	for (const row of rows) {
		const key = `${row.provider}/${row.handle || row.id}`;
		seen.set(key, (seen.get(key) ?? 0) + 1);
	}

	return (row: AggregatorAccountRow) => {
		const label = row.handle || row.id;

		if ((seen.get(`${row.provider}/${label}`) ?? 0) > 1) {
			return `${label} (…${row.id.slice(-4)})`;
		}

		return label;
	};
};
