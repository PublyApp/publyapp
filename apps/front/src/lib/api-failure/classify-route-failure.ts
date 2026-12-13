import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

import {
	MALFORMED_ID_TRANSLATION_KEY,
	isProblemStatus,
} from './problem-status';

/**
 * The failure surfaces a route owns: a missing entity (404, or a 400 carrying
 * the malformed-id key), a forbidden one (403), a classifiable load failure,
 * or an error with no API-failure shape (a programming error, not a server
 * answer — route boundaries rethrow those instead of guessing a view).
 */
export type RouteFailure =
	| 'not-found'
	| 'forbidden'
	| 'failed'
	| 'unclassified';

/** Classifies a route failure from the raw error once, so every error view
 * resolves the same status and translation-key combinations to the same
 * surface. */
export const classifyRouteFailure = (error: unknown): RouteFailure => {
	const failure = toApiFailure(error);

	if (
		isProblemStatus(failure, 404) ||
		isProblemStatus(failure, 400, MALFORMED_ID_TRANSLATION_KEY)
	) {
		return 'not-found';
	}

	if (isProblemStatus(failure, 403)) {
		return 'forbidden';
	}

	if (
		failure.kind === 'problem' ||
		failure.kind === 'network' ||
		failure.kind === 'validation'
	) {
		return 'failed';
	}

	return 'unclassified';
};
