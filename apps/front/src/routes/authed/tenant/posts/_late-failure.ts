import { toastTranslated } from '~/lib/mutation-feedback/mutation-toast';

import { shouldLogoutForFailure } from '@org/shared-ts/lib/should-logout-for-failure';

/** The one word a person gets about a request they left behind. */
export const toastLate = (key: string) =>
	toastTranslated('error', key, 'posts', {});

/** Says, once, that a request the person left behind failed: nobody is
 * waiting for it, so the toast is the only word they get. An ended session
 * goes to the central logout instead. */
export const toastLateFailure = (key: string) => (error: unknown) => {
	if (!shouldLogoutForFailure(error)) {
		toastLate(key);
	}
};

/** The draft is saved but its images never went across (the person left). */
export const toastSavedWithoutImages = () =>
	toastLate('posts:post-saved-without-images-after-leaving');
