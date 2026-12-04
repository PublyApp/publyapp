import { classifyRouteFailure } from '~/lib/api-failure/classify-route-failure';

/**
 * The failure surfaces this route can own, classified from an error by
 * `classifyRoleDetailsFailure`.
 */
export type RoleDetailsErrorSurface =
	| 'not-found'
	| 'forbidden'
	| 'load-failed'
	| 'unclassified';

/**
 * The ONE status classifier for this route's failures — shared verbatim by
 * the page body's error path (`TenantRoleDetailsError`) and the route's
 * `errorComponent` (#851 round 2), so a loader rejection resolves to the
 * same surface the equivalent in-page failure would. `unclassified` marks a
 * failure with no recognizable API-failure shape (a programming error, not
 * a server answer); the route boundary rethrows those to the parent layout
 * boundary instead of guessing a view for them.
 */
export const classifyRoleDetailsFailure = (
	error: unknown,
): RoleDetailsErrorSurface => {
	const failure = classifyRouteFailure(error);

	if (failure === 'failed') {
		return 'load-failed';
	}

	return failure;
};
