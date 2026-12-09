import type { z } from 'zod';

import { throwServerFailurePayload } from './server-failure';

/**
 * The field-error codes of a validation failure, shared with the API's 422
 * so one translator reads both: a server function that rejects a tampered
 * request answers like the API would, never with zod's own text.
 */
export type ValidationCode =
	| 'required'
	| 'min_length'
	| 'max_length'
	| 'email'
	| 'invalid';

/** Field errors of a body that is not an object at all. */
const ROOT_FIELD = 'root';

type Issue = z.core.$ZodIssue;

type SafeParse<T> = (data: unknown) =>
	| { success: true; data: T }
	| {
			success: false;
			error: { issues: readonly Issue[] };
	  };

/** True when the request has nothing at the issue's path (field absent). */
const isMissing = (data: unknown, path: readonly PropertyKey[]): boolean => {
	let current = data;
	for (const key of path) {
		if (current === null || typeof current !== 'object') {
			return true;
		}
		current = Object.getOwnPropertyDescriptor(current, key)?.value;
	}
	return current === undefined;
};

const BOUND_CODES: Partial<Record<Issue['code'], ValidationCode>> = {
	too_big: 'max_length',
	too_small: 'min_length',
};

const toCode = (issue: Issue, data: unknown): ValidationCode => {
	if (issue.path.length > 0 && isMissing(data, issue.path)) {
		return 'required';
	}
	if (issue.code === 'invalid_format' && issue.format === 'email') {
		return 'email';
	}
	if (issue.code === 'too_small' && issue.origin === 'string') {
		// An empty string fails `min(1)`: the field was left blank.
		return Number(issue.minimum) <= 1 ? 'required' : 'min_length';
	}
	return BOUND_CODES[issue.code] ?? 'invalid';
};

/** Zod issues as the API's `errors` dictionary: field path -> codes. */
export const toFieldErrors = (
	issues: readonly Issue[],
	data: unknown,
): Record<string, string[]> => {
	const byField = new Map<string, Set<ValidationCode>>();
	for (const issue of issues) {
		const field = issue.path.map(String).join('.') || ROOT_FIELD;
		const codes = byField.get(field) ?? new Set<ValidationCode>();
		codes.add(toCode(issue, data));
		byField.set(field, codes);
	}
	return Object.fromEntries(
		[...byField].map(([field, codes]) => [field, [...codes]]),
	);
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
	return throwServerFailurePayload({
		responseStatusCode: 422,
		status: 422,
		// i18n-guard-ignore: no-hardcoded-ui-literal — internal metadata, never rendered raw.
		title: 'Validation failed',
		// i18n-guard-ignore: no-hardcoded-ui-literal — see title above.
		detail: 'One or more input fields are invalid.',
		errors: toFieldErrors(result.error.issues, data),
		translationKey: 'unprocessable-entity',
	});
};
