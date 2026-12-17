import { isProblemFailure } from '@org/shared-ts/lib/api-failure/types';
import type { ApiFailure } from '@org/shared-ts/lib/api-failure/types';

/**
 * The `translationKey` the API sets on a 400 whose path id could not be
 * parsed. A details page reads it as "not found" rather than a load failure.
 */
export const MALFORMED_ID_TRANSLATION_KEY = 'malformed-id';

/**
 * True when `failure` is an API problem carrying `status` and, when given,
 * exactly `translationKey`. Callers normalise the raw error with
 * `toApiFailure` once and reuse the failure.
 */
export const isProblemStatus = (
	failure: ApiFailure,
	status: number,
	translationKey?: string,
): boolean =>
	isProblemFailure(failure) &&
	failure.status === status &&
	(translationKey === undefined || failure.translationKey === translationKey);
