import { toApiFailure } from '@org/shared-ts/lib/api-failure/to-api-failure';
import type { FieldErrorCode } from '@org/shared-ts/lib/api-failure/types';
import { logger, toLogError } from '@org/shared-ts/lib/logger';
import type { JsonObject } from '@org/shared-ts/types/json.types';

export type ServerFailurePayload = {
	responseStatusCode: number;
	status: number;
	title: string;
	detail: string;
	errors?: Record<string, string[]>;
	/** The API's machine-readable code per field error, for the client to translate. */
	errorCodes?: Record<string, FieldErrorCode[]>;
	translationKey?: string;
	/** The API problem's `traceId` extension (look in the API log), or, for an
	 * unknown failure, an id minted by the front and prefixed `front-` (look in
	 * the front's log, which holds the raw error under the same id). */
	traceId?: string;
};

const readTraceId = (
	extensions: JsonObject | undefined,
): string | undefined => {
	const traceId = extensions?.traceId;
	if (typeof traceId !== 'string' || !traceId.trim()) {
		return undefined;
	}
	return traceId.trim();
};

/**
 * The text the browser gets for a failure nobody classified. The raw message
 * (it can name an internal host or carry a stack) stays in the server log,
 * next to the correlation id the browser receives as `traceId`.
 */
/** Marks an id minted by the front (it is in the front's log, not the API's). */
const FRONT_TRACE_ID_PREFIX = 'front-';
const UNKNOWN_FAILURE_DETAIL = 'An unexpected error occurred';

const toUnknownFailurePayload = (error: unknown) => {
	const traceId = `${FRONT_TRACE_ID_PREFIX}${crypto.randomUUID()}`;
	logger.error('server failure of unknown kind', {
		traceId,
		error: toLogError(error),
	});
	return {
		responseStatusCode: 500,
		status: 500,
		title: 'Request failed',
		detail: UNKNOWN_FAILURE_DETAIL,
		traceId,
	} satisfies ServerFailurePayload;
};

// Internal ServerFailure metadata, never rendered raw: the displayed copy comes
// from t() keyed off .status/.translationKey (__root.tsx).
// i18n-guard-ignore: no-hardcoded-ui-literal — see comment above.
const VALIDATION_FAILURE_TITLE = 'Validation failed';
// i18n-guard-ignore: no-hardcoded-ui-literal — see comment above.
const VALIDATION_FAILURE_DETAIL = 'One or more input fields are invalid.';

/** A 422 field-errors payload: one builder for an API failure and a local zod one. */
export const toValidationFailurePayload = (
	errors: Record<string, string[]>,
	errorCodes: Record<string, FieldErrorCode[]> | undefined,
) =>
	({
		responseStatusCode: 422,
		status: 422,
		title: VALIDATION_FAILURE_TITLE,
		detail: VALIDATION_FAILURE_DETAIL,
		errors,
		errorCodes,
		translationKey: 'unprocessable-entity',
	}) satisfies ServerFailurePayload;

export const toServerFailurePayload = (
	error: unknown,
	fallbackMessage: string,
) => {
	const failure = toApiFailure(error);

	if (failure.kind === 'validation') {
		const base = toValidationFailurePayload(
			failure.fieldErrors,
			failure.fieldErrorCodes,
		);
		return {
			...base,
			responseStatusCode: failure.status,
			status: failure.status,
			title: failure.title ?? base.title,
			detail: failure.detail ?? base.detail,
			translationKey: failure.translationKey,
			traceId: readTraceId(failure.extensions),
		};
	}

	if (failure.kind === 'problem') {
		return {
			responseStatusCode: failure.status,
			status: failure.status,
			// i18n-guard-ignore: no-hardcoded-ui-literal — see title above.
			title: failure.title ?? 'Request failed',
			// i18n-guard-ignore: no-hardcoded-ui-literal — see title above.
			detail: failure.detail ?? 'Request failed',
			translationKey: failure.translationKey,
			traceId: readTraceId(failure.extensions),
		};
	}

	if (failure.kind === 'unknown') {
		return toUnknownFailurePayload(error);
	}

	return {
		responseStatusCode: 500,
		status: 500,
		title: 'Request failed',
		detail: fallbackMessage,
	};
};

/**
 * A real `Error` subclass carrying the same fields the plain-object failures
 * this module used to throw did — `toApiFailure`'s duck-typed
 * `readProblemDetails` reads any object with these fields regardless of
 * whether it's an `Error`, so this is a drop-in replacement that additionally
 * gets a stack trace and `instanceof Error` support.
 */
export class ServerFailure extends Error {
	responseStatusCode: number;
	status: number;
	title: string;
	detail: string;
	errors?: Record<string, string[]>;
	errorCodes?: Record<string, FieldErrorCode[]>;
	translationKey?: string;
	traceId?: string;

	constructor(payload: ServerFailurePayload) {
		super(payload.detail);
		this.name = 'ServerFailure';
		this.responseStatusCode = payload.responseStatusCode;
		this.status = payload.status;
		this.title = payload.title;
		this.detail = payload.detail;
		this.errors = payload.errors;
		this.errorCodes = payload.errorCodes;
		this.translationKey = payload.translationKey;
		this.traceId = payload.traceId;
	}
}

export const throwServerFailure = (
	error: unknown,
	fallbackMessage: string,
): never => {
	throw new ServerFailure(toServerFailurePayload(error, fallbackMessage));
};

export const throwServerFailurePayload = (
	payload: ServerFailurePayload,
): never => {
	throw new ServerFailure(payload);
};
