import type { ProblemFailure } from '@org/shared-ts/lib/api-failure/types';

/** An `ApiFailure` problem carrying `status` and, when given, exactly
 * `translationKey`, for predicate and classifier tests. */
export const problemFailure = (
	status: number,
	translationKey?: string,
): ProblemFailure => ({
	kind: 'problem',
	status,
	translationKey,
	detail: undefined,
	title: undefined,
});
