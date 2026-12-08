import { createSerializationAdapter } from '@tanstack/react-router';

import { ServerFailure } from './server-failure';
import type { ServerFailurePayload } from './server-failure';

/**
 * Start's default error plugin keeps only an Error's `message`, so a
 * `ServerFailure` thrown by a server function reached the browser as a plain
 * `Error(detail)`: status, field errors and translation key were lost and no
 * form could show a server validation error under its field. This adapter
 * sends the whole payload and rebuilds the `ServerFailure` on the other side.
 */
export const serverFailureAdapter = createSerializationAdapter<
	ServerFailure,
	ServerFailurePayload
>({
	key: 'ServerFailure',
	test: (value): value is ServerFailure => value instanceof ServerFailure,
	toSerializable: (failure) => ({
		responseStatusCode: failure.responseStatusCode,
		status: failure.status,
		title: failure.title,
		detail: failure.detail,
		errors: failure.errors,
		errorCodes: failure.errorCodes,
		translationKey: failure.translationKey,
		traceId: failure.traceId,
	}),
	fromSerializable: (payload) => new ServerFailure(payload),
});
