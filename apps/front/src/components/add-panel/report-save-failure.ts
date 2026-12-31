import {
	displayLocalMutationFailure,
	toastLocalMutationResult,
} from '~/lib/mutation-feedback/mutation-toast';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

/** One message per failure: the server's cause, or « it is gone »; else the panel's alone. */
export const reportSaveFailure = async (error: unknown, gone: string) => {
	const failure = toApiFailure(error);
	if (failure.kind === 'problem' && failure.status === 404) {
		toastLocalMutationResult.error(gone);
	} else if (
		failure.kind === 'network' ||
		(failure.kind === 'problem' && failure.translationKey)
	) {
		await displayLocalMutationFailure(error, '');
	}
};
