import { createSerializationAdapter } from '@tanstack/react-router';

import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';

import { ServerFailure, toServerFailurePayload } from './server-failure';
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
		additionalData: failure.additionalData,
		traceId: failure.traceId,
	}),
	fromSerializable: (payload) => new ServerFailure(payload),
});

/**
 * The one net for every other `Error` that leaves the server: Start's default
 * plugin keeps an Error's `message` and sends it, for server-function errors,
 * SSR loader errors and the errors of dehydrated queries alike. This adapter
 * sends the same sanitized payload a `ServerFailure` gets (generic detail and
 * a `front-` trace id for an unknown failure, the raw error only in the log)
 * and must be registered AFTER `serverFailureAdapter`. Network and abort
 * failures keep the default plugin: their meaning rides on the message and
 * they carry no internal text.
 */
export const sanitizedErrorAdapter = createSerializationAdapter<
	Error,
	ServerFailurePayload
>({
	key: 'SanitizedError',
	test: (value): value is Error => {
		if (!(value instanceof Error)) {
			return false;
		}
		const { kind } = toApiFailure(value);
		return kind !== 'network' && kind !== 'abort';
	},
	toSerializable: (error) =>
		toServerFailurePayload(error, 'an unexpected error occurred'),
	fromSerializable: (payload) => new ServerFailure(payload),
});

/** Order matters: the first adapter whose `test` accepts a value wins. */
export const serializationAdapters = [
	serverFailureAdapter,
	sanitizedErrorAdapter,
];
