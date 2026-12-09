import type { JsonObject } from '../../types/json.types';

export type ProblemFailure = {
	kind: 'problem';
	status: number;
	translationKey: string | undefined;
	detail: string | undefined;
	title: string | undefined;
	/** The problem's machine-readable extension members (`destination`,
	 * `segmentNumber`, `reason`, ...), when the API sent any. A problem response
	 * is external JSON, so its members are read as {@link JsonValue}s rather
	 * than asserted into a shape the API never promised. */
	extensions?: JsonObject;
};

/** One field error as the API sends it: a stable code and the values its
 * message is built from (`{ code: 'min_length', params: { min: '12' } }`). */
export type FieldErrorCode = {
	code: string;
	params: Record<string, string>;
};

export type ValidationFailure = {
	kind: 'validation';
	status: number;
	translationKey: string | undefined;
	detail: string | undefined;
	title: string | undefined;
	extensions?: JsonObject;
	fieldErrors: Record<string, string[]>;
	/** The same fields as `fieldErrors`, one code per message in the same order.
	 * Absent when the API sent none (an older server, a handler-built problem). */
	fieldErrorCodes?: Record<string, FieldErrorCode[]>;
};

export type NetworkFailure = {
	kind: 'network';
	message: string;
};

export type AbortFailure = {
	kind: 'abort';
};

export type UnknownFailure = {
	kind: 'unknown';
	message: string;
};

export type ApiFailure =
	| ProblemFailure
	| ValidationFailure
	| NetworkFailure
	| AbortFailure
	| UnknownFailure;

export const isValidationFailure = (
	failure: ApiFailure,
): failure is ValidationFailure => {
	return failure.kind === 'validation';
};

export const isProblemFailure = (
	failure: ApiFailure,
): failure is ProblemFailure => {
	return failure.kind === 'problem';
};

export const isNetworkFailure = (
	failure: ApiFailure,
): failure is NetworkFailure => {
	return failure.kind === 'network';
};

export const isAbortFailure = (
	failure: ApiFailure,
): failure is AbortFailure => {
	return failure.kind === 'abort';
};

export const isUnknownFailure = (
	failure: ApiFailure,
): failure is UnknownFailure => {
	return failure.kind === 'unknown';
};
