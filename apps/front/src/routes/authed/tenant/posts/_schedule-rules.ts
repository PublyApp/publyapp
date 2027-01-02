import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

/** A 404 from the server: the post is gone. */
export const isNotFound = (error: unknown): boolean => {
	if (!error) {
		return false;
	}
	const failure = toApiFailure(error);
	return failure.kind === 'problem' && failure.status === 404;
};
