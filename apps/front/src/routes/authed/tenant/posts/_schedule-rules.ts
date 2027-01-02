import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

/** A 404 from the server: the post is gone. */
export const isNotFound = (error: unknown): boolean => {
	if (!error) {
		return false;
	}
	const failure = toApiFailure(error);
	return failure.kind === 'problem' && failure.status === 404;
};

/** Why a row's state forbids an action (`allowed` are the states that do not). */
export const blockedReasonKey = (
	status: string | null,
	allowed: string[],
): string | null => {
	if (status !== null && allowed.includes(status)) {
		return null;
	}
	switch (status) {
		case 'in_progress':
			return 'posts:cancel-schedule-reason-sending';
		case 'paused':
			return 'posts:cancel-schedule-reason-paused';
		case 'published':
			return 'posts:cancel-schedule-reason-published';
		default:
			return 'posts:cancel-schedule-reason-failed';
	}
};
