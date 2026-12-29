import { toastTranslated } from '~/lib/mutation-feedback/mutation-toast';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

/** Says, once, that a request the person left behind failed: nobody is
 * waiting for it, so the toast is the only word they get. An ended session
 * goes to the central logout instead. */
export const toastLateFailure = (key: string) => (error: unknown) => {
	if (!shouldLogoutForFailure(error)) {
		toastTranslated('error', key, 'posts', {});
	}
};
