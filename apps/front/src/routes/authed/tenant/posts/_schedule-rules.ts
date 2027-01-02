import type { ScheduledPublicationRow } from '~/lib/query/tenant-scheduled-publications';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

/** A 404 from the server: the post is gone. */
export const isNotFound = (error: unknown): boolean => {
	if (!error) {
		return false;
	}
	const failure = toApiFailure(error);
	return failure.kind === 'problem' && failure.status === 404;
};

/** Parked « to be checked »: the earlier send may have reached the provider, so the
 * server leaves the row alone when the date changes. */
export const isToCheck = (row: ScheduledPublicationRow): boolean =>
	row.status === 'paused' && row.failureCategory === 'needs_review';

/** The rows a date change moves: scheduled, or paused and not to be checked. */
export const isMovable = (row: ScheduledPublicationRow): boolean =>
	(row.status === 'scheduled' || row.status === 'paused') && !isToCheck(row);
