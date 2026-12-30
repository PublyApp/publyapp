import { getLocalizedFailureMessage } from '~/lib/i18n/localized-failure-message';
import type { useResponseMessageTranslator } from '~/lib/i18n/use-response-message-translator';
import type { AggregatorAccountRow } from '~/lib/query/aggregators';
import { socialAccountFailureReason } from '~/lib/social-accounts/failure-reason';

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

/** The second line of an account: its network, then what keeps it from being
 * imported (not supported, already imported) and its health problem. */
export const accountDetail = (
	row: AggregatorAccountRow,
	name: string,
	t: Translate,
): string => {
	const reason = socialAccountFailureReason(row.failureReason);

	return [
		providerLabel(row.provider, t),
		row.supported ? undefined : t('settings:aggregator-import-unsupported'),
		row.alreadyImported
			? t('settings:aggregator-import-already-imported')
			: undefined,
		reason ? t(reason.sentenceKey, { name }) : undefined,
	]
		.filter(Boolean)
		.join(' · ');
};
