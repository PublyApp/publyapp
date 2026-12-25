import { useTranslation } from 'react-i18next';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

import { getLocalizedFailureMessage } from './localized-failure-message';
import { useResponseMessageTranslator } from './use-response-message-translator';

/**
 * The text to show when an image upload fails: the API's own (translated)
 * message, or a translated generic one when the request never got an answer
 * (a refused oversize body can reset the connection, which the browser reports
 * as the raw "Failed to fetch"; #2421).
 */
export const useImageUploadFailureMessage = (
	fallbackKey: 'an-error-occurred' | 'logo-upload-failed' = 'an-error-occurred',
) => {
	const { t } = useTranslation('common');
	const translate = useResponseMessageTranslator();

	// `update`: a remove, reorder, alt or save, where no upload was attempted.
	return (error: unknown, action: 'upload' | 'update' = 'upload'): string => {
		const failure = toApiFailure(error);
		if (failure.kind === 'network') {
			return t(
				action === 'upload' ? 'image-upload-failed' : 'image-action-failed',
			);
		}
		return getLocalizedFailureMessage(failure, {
			fallback: t(fallbackKey),
			translate,
		});
	};
};
