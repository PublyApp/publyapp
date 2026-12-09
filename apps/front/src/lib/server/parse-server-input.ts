import type { z } from 'zod';

import type { FieldErrorCode } from '@org/shared-ts/lib/api-failure/types';

import {
	throwServerFailurePayload,
	toValidationFailurePayload,
} from './server-failure';

/** Field errors of a body that is not an object at all. */
const ROOT_FIELD = 'root';

/**
 * Every code this mapper can emit, declared once. Each one must have a
 * sentence in validation.{en,fr}.json (pinned by the test next to this file)
 * and a twin in the API's ValidationErrorCodes.
 */
export const EMITTED_CODES = {
	required: 'required',
	email: 'email',
	minLength: 'min_length',
	maxLength: 'max_length',
	exactLength: 'exact_length',
	format: 'format',
	greaterThan: 'greater_than',
	greaterThanOrEqual: 'greater_than_or_equal',
	lessThan: 'less_than',
	lessThanOrEqual: 'less_than_or_equal',
	invalid: 'invalid',
} as const;

type EmittedCode = (typeof EMITTED_CODES)[keyof typeof EMITTED_CODES];

type Issue = z.core.$ZodIssue;

type SafeParse<T> = (data: unknown) =>
	| { success: true; data: T }
	| {
			success: false;
			error: { issues: readonly Issue[] };
	  };

/** True when the request has nothing at the issue's path (absent or null, as the API's NotNull). */
const isMissing = (data: unknown, path: readonly PropertyKey[]): boolean => {
	let current = data;
	for (const key of path) {
		if (current === null || typeof current !== 'object') {
			return true;
		}
		current = Object.getOwnPropertyDescriptor(current, key)?.value;
	}
	return current === undefined || current === null;
};

const NUMERIC_ORIGINS: ReadonlySet<string> = new Set([
	'number',
	'int',
	'bigint',
]);

const withParam = (
	code: EmittedCode,
	param: string,
	value: number | bigint,
): FieldErrorCode => ({ code, params: { [param]: String(value) } });

const REQUIRED: FieldErrorCode = { code: EMITTED_CODES.required, params: {} };
const PLAIN_INVALID: FieldErrorCode = {
	code: EMITTED_CODES.invalid,
	params: {},
};

/** A too-small issue: the string's min length, or a number's lower bound. */
const toTooSmallCode = (issue: z.core.$ZodIssueTooSmall): FieldErrorCode => {
	if (issue.origin === 'string') {
		if (issue.exact) {
			return withParam(EMITTED_CODES.exactLength, 'length', issue.minimum);
		}
		// An empty string fails `min(1)`: the field was left blank.
		if (Number(issue.minimum) <= 1) {
			return REQUIRED;
		}
		return withParam(EMITTED_CODES.minLength, 'min', issue.minimum);
	}
	if (NUMERIC_ORIGINS.has(issue.origin)) {
		const code = issue.inclusive
			? EMITTED_CODES.greaterThanOrEqual
			: EMITTED_CODES.greaterThan;
		return withParam(code, 'value', issue.minimum);
	}
	return PLAIN_INVALID;
};

/** A too-big issue: the string's max length, or a number's upper bound. */
const toTooBigCode = (issue: z.core.$ZodIssueTooBig): FieldErrorCode => {
	if (issue.origin === 'string') {
		if (issue.exact) {
			return withParam(EMITTED_CODES.exactLength, 'length', issue.maximum);
		}
		return withParam(EMITTED_CODES.maxLength, 'max', issue.maximum);
	}
	if (NUMERIC_ORIGINS.has(issue.origin)) {
		const code = issue.inclusive
			? EMITTED_CODES.lessThanOrEqual
			: EMITTED_CODES.lessThan;
		return withParam(code, 'value', issue.maximum);
	}
	return PLAIN_INVALID;
};

const toFormatCode = (
	issue: z.core.$ZodIssueInvalidStringFormat,
): FieldErrorCode => {
	if (issue.format === 'email') {
		return { code: EMITTED_CODES.email, params: {} };
	}
	return { code: EMITTED_CODES.format, params: {} };
};

const toCode = (issue: Issue, data: unknown): FieldErrorCode => {
	if (issue.path.length > 0 && isMissing(data, issue.path)) {
		return REQUIRED;
	}
	switch (issue.code) {
		case 'too_small':
			return toTooSmallCode(issue);
		case 'too_big':
			return toTooBigCode(issue);
		case 'invalid_format':
			return toFormatCode(issue);
		default:
			return PLAIN_INVALID;
	}
};

const sameCode = (a: FieldErrorCode, b: FieldErrorCode): boolean =>
	JSON.stringify(a) === JSON.stringify(b);

/** Zod issues as the API's `errorCodes` dictionary: field path -> codes. */
export const toFieldErrorCodes = (issues: readonly Issue[], data: unknown) => {
	const byField = new Map<string, FieldErrorCode[]>();
	for (const issue of issues) {
		const field = issue.path.map(String).join('.') || ROOT_FIELD;
		const codes = byField.get(field) ?? [];
		const code = toCode(issue, data);
		if (!codes.some((known) => sameCode(known, code))) {
			codes.push(code);
		}
		byField.set(field, codes);
	}
	return Object.fromEntries(byField);
};

/**
 * The one input validator of every server function: parse with the schema,
 * or throw the same 422 field errors an API validation failure carries.
 */
export const parseServerInput = <T>(
	schema: { safeParse: SafeParse<T> },
	data: unknown,
): T => {
	const result = schema.safeParse(data);
	if (result.success) {
		return result.data;
	}
	const errorCodes = toFieldErrorCodes(result.error.issues, data);
	return throwServerFailurePayload(
		toValidationFailurePayload(
			// The code word stands in for the message, as for an older client.
			Object.fromEntries(
				Object.entries(errorCodes).map(([field, codes]) => [
					field,
					codes.map(({ code }) => code),
				]),
			),
			errorCodes,
		),
	);
};
