import { displayLocalMutationFailure } from '~/lib/mutation-feedback/mutation-toast';

import {
	getFailureMessage,
	toApiFailure,
} from '@org/shared-ts/lib/api-failure/to-api-failure';
import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

/**
 * The shared save flow of a dirty-fields form: clear the server error, send
 * the patch, route an auth failure to logout, surface any other failure, and
 * only on success run `onSaved` (commit the fields, refetch, toast).
 */
export const saveDirtyPatch = async <Saved>({
	send,
	onSaved,
	fallbackMessage,
	setServerError,
	setShouldLogout,
}: {
	send: () => Promise<Saved>;
	onSaved: () => Promise<void>;
	fallbackMessage: string;
	setServerError: (message: string) => void;
	setShouldLogout: (shouldLogout: boolean) => void;
}): Promise<void> => {
	setServerError('');

	try {
		await send();
	} catch (error) {
		if (shouldLogoutForFailure(error)) {
			setShouldLogout(true);
			return;
		}

		setServerError(
			getFailureMessage(toApiFailure(error), { fallback: fallbackMessage }),
		);
		await displayLocalMutationFailure(error, fallbackMessage);
		return;
	}

	await onSaved();
};
