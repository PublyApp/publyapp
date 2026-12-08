import type { JsonObject } from '../../types/json.types';
import type {
	AbortFailure,
	ApiFailure,
	FieldErrorCode,
	NetworkFailure,
	ProblemFailure,
	UnknownFailure,
	ValidationFailure,
} from './types';

/**
 * Read an untyped value as a JSON object. This file is the parse boundary for
 * problem payloads: whatever the API/transport sent arrives as `unknown`, and
 * narrowing it to `JsonObject` before probing members is the honest claim —
 * the members really are JSON values, not a shape we know.
 */
const asRecord = (value: unknown): JsonObject | undefined => {
	if (!value || typeof value !== 'object') {
		return undefined;
	}

	return value as JsonObject;
};

const toNumber = (value: unknown): number | undefined => {
	if (typeof value !== 'number' || Number.isNaN(value)) {
		return undefined;
	}

	if (Number.isInteger(value) && value >= 100 && value <= 599) {
		return value;
	}
	return undefined;
};

const toString = (value: unknown): string | undefined => {
	if (typeof value === 'string') {
		return value;
	}
	return undefined;
};

// FluentValidation's `ValidationResult.ToDictionary()` keys the 422 body by
// the rule's PropertyName verbatim (`RuleFor(x => x.Email)` -> `"Email"`),
// so every consumer that reads `fieldErrors.<camelCase>` would otherwise miss
// every field error. Normalising once here means no form has to know the
// wire casing.
const toCamelCase = (field: string): string => {
	if (field.length === 0) {
		return field;
	}

	if (/^[A-Z0-9_]+$/.test(field)) {
		return field.toLowerCase();
	}

	const leadingAcronymMatch = /^[A-Z]+(?=[A-Z][a-z])/.exec(field);
	if (leadingAcronymMatch) {
		const prefix = leadingAcronymMatch[0].toLowerCase();
		return prefix + field.slice(leadingAcronymMatch[0].length);
	}

	return field.charAt(0).toLowerCase() + field.slice(1);
};

// Reads a `field -> [items]` dictionary, keeping the items `parseItem` accepts.
const toRecordOfArrays = <TItem>(
	value: unknown,
	parseItem: (candidate: unknown) => TItem | undefined,
): Record<string, TItem[]> | undefined => {
	if (!value || typeof value !== 'object') {
		return undefined;
	}

	// Kiota deserialises the free-form `errors` dictionary into an
	// AdditionalDataHolder: the field names live under `additionalData`, not on
	// the object itself. Accept both shapes here, once.
	const record = value as JsonObject;
	const rows = Object.entries({
		...record,
		...asRecord(record.additionalData),
	}).filter(([field]) => field !== 'additionalData');
	if (rows.length === 0) {
		return undefined;
	}

	const parsed: Record<string, TItem[]> = {};
	for (const [field, candidates] of rows) {
		if (!Array.isArray(candidates)) {
			continue;
		}

		const items = candidates
			.map(parseItem)
			.filter((item): item is TItem => item !== undefined);
		if (items.length > 0) {
			parsed[toCamelCase(field)] = items;
		}
	}

	if (Object.keys(parsed).length > 0) {
		return parsed;
	}
	return undefined;
};

const toMessage = (candidate: unknown): string | undefined =>
	typeof candidate === 'string' && candidate ? candidate : undefined;

const toFieldErrorCode = (candidate: unknown): FieldErrorCode | undefined => {
	const record = asRecord(candidate);
	const code = toString(record?.code);
	if (!record || !code) {
		return undefined;
	}

	const params: Record<string, string> = {};
	for (const [name, value] of Object.entries(asRecord(record.params) ?? {})) {
		if (typeof value === 'string' || typeof value === 'number') {
			params[name] = String(value);
		}
	}
	return { code, params };
};

type ProblemLike = {
	translationKey: string | undefined;
	detail: string | undefined;
	title: string | undefined;
	status: number | undefined;
	responseStatusCode: number | undefined;
	errors: Record<string, string[]> | undefined;
	errorCodes: Record<string, FieldErrorCode[]> | undefined;
	extensions: JsonObject | undefined;
};

const hasMeaningfulProblemDetails = (problem: ProblemLike): boolean =>
	problem.status !== undefined ||
	problem.responseStatusCode !== undefined ||
	problem.title !== undefined ||
	problem.detail !== undefined ||
	problem.translationKey !== undefined ||
	(problem.errors !== undefined && Object.keys(problem.errors).length > 0);

const readProblemDetails = (value: unknown): ProblemLike | undefined => {
	const candidate = asRecord(value);
	if (!candidate) {
		return undefined;
	}

	return {
		translationKey: toString(candidate.translationKey),
		detail: toString(candidate.detail),
		title: toString(candidate.title),
		status: toNumber(candidate.status),
		responseStatusCode: toNumber(candidate.responseStatusCode),
		errors: toRecordOfArrays(candidate.errors, toMessage),
		errorCodes: toRecordOfArrays(candidate.errorCodes, toFieldErrorCode),
		// Kiota keeps the problem's extension members in `additionalData`.
		extensions: asRecord(candidate.additionalData),
	};
};

const pickResponseStatus = (...values: Array<number | undefined>): number => {
	for (const value of values) {
		if (value !== undefined) {
			return value;
		}
	}

	return 500;
};

type ParsedProblemLike = {
	source: ProblemLike;
	body: ProblemLike | undefined;
	root: ProblemLike | undefined;
	nested: ProblemLike | undefined;
};

const parseProblem = (error: unknown): ParsedProblemLike | undefined => {
	const errorRecord = asRecord(error);
	if (!errorRecord) {
		return undefined;
	}

	const bodyProblem = asRecord(errorRecord.body);
	const nestedProblem = asRecord(errorRecord.error);

	const root = readProblemDetails(errorRecord);
	const body = bodyProblem ? readProblemDetails(bodyProblem) : undefined;
	const nested = nestedProblem ? readProblemDetails(nestedProblem) : undefined;
	const candidates = [body, nested, root];
	const source = candidates.find(
		(candidate): candidate is ProblemLike =>
			candidate !== undefined && hasMeaningfulProblemDetails(candidate),
	);

	if (!source) {
		return undefined;
	}

	return {
		source,
		body,
		root,
		nested,
	};
};

const toProblemFailure = (error: unknown): ProblemFailure | undefined => {
	const parsedProblem = parseProblem(error);
	if (!parsedProblem) {
		return undefined;
	}

	const { source, root } = parsedProblem;
	const status = pickResponseStatus(source.status, root?.responseStatusCode);

	return {
		kind: 'problem',
		status,
		translationKey: source.translationKey,
		detail: source.detail,
		title: source.title,
		extensions: source.extensions,
	};
};

const toValidationFailure = (error: unknown): ValidationFailure | undefined => {
	const parsedProblem = parseProblem(error);
	if (!parsedProblem) {
		return undefined;
	}

	const { body, nested, root } = parsedProblem;
	const source = [body, nested, root].find(
		(problem): problem is ProblemLike =>
			problem !== undefined &&
			problem.errors !== undefined &&
			Object.keys(problem.errors).length > 0,
	);
	if (!source) {
		return undefined;
	}

	const status = pickResponseStatus(source.status, root?.responseStatusCode);

	return {
		kind: 'validation',
		status,
		translationKey: source.translationKey,
		detail: source.detail,
		title: source.title,
		extensions: source.extensions,
		fieldErrors: source.errors ?? {},
		fieldErrorCodes: source.errorCodes,
	};
};

/**
 * The fetch failures of Chrome ("Failed to fetch"), Firefox ("NetworkError..."),
 * Safari ("Load failed"), React Native and Node ("fetch failed"), when the
 * request never got an answer. The one list the classifier and the front's
 * `error-kind.ts` both use.
 */
export const NETWORK_FAILURE_MESSAGE =
	/failed to fetch|fetch failed|networkerror|load failed|network request failed/i;

export const toApiFailure = (error: unknown): ApiFailure => {
	const validationFailure = toValidationFailure(error);
	if (validationFailure) {
		return validationFailure;
	}

	const problemFailure = toProblemFailure(error);
	if (problemFailure) {
		return problemFailure;
	}

	if (
		(typeof DOMException !== 'undefined' &&
			error instanceof DOMException &&
			error.name === 'AbortError') ||
		(error instanceof Error && error.name === 'AbortError')
	) {
		return {
			kind: 'abort',
		} satisfies AbortFailure;
	}

	if (error instanceof TypeError) {
		const message = error.message;
		if (NETWORK_FAILURE_MESSAGE.test(message)) {
			return {
				kind: 'network',
				message:
					error.message || 'Network error - please check your connection',
			} satisfies NetworkFailure;
		}
	}

	if (typeof Response !== 'undefined' && error instanceof Response) {
		return {
			kind: 'problem',
			status: error.status,
			translationKey: undefined,
			detail: error.statusText || `HTTP ${error.status}`,
			title: error.statusText || `HTTP ${error.status}`,
		};
	}

	if (
		error != null &&
		typeof error === 'object' &&
		'responseStatusCode' in error &&
		typeof error.responseStatusCode === 'number'
	) {
		const statusCode = toNumber(error.responseStatusCode);
		const httpErrorLabel =
			statusCode === undefined ? 'HTTP Error 500' : `HTTP Error ${statusCode}`;
		return {
			kind: 'problem',
			status: statusCode ?? 500,
			translationKey: undefined,
			detail:
				statusCode !== undefined && error instanceof Error
					? error.message
					: httpErrorLabel,
			title: httpErrorLabel,
		};
	}

	if (error instanceof Error) {
		return {
			kind: 'unknown',
			message: error.message || 'An unexpected error occurred',
		} satisfies UnknownFailure;
	}

	return {
		kind: 'unknown',
		message: typeof error === 'string' ? error : 'An unexpected error occurred',
	};
};

type GetFailureMessageOptions = {
	fallback?: string;
	/**
	 * Resolves a backend `translationKey` (the `response-message` namespace) in
	 * the viewer's language, or `undefined` when the locale has no entry for it.
	 * `extensions` are the problem's machine-readable members, for a resolver
	 * that builds a specific message from them. A problem's `detail` is the
	 * API's own plain-words text and is always English, and often specific; a
	 * resolver that returns a message wins over it, one that returns
	 * `undefined` (or no resolver) leaves `detail` / `title` in place.
	 */
	translate?: (
		translationKey: string,
		extensions: JsonObject,
	) => string | undefined;
};

const translateKey = (
	failure: ProblemFailure | ValidationFailure,
	options: GetFailureMessageOptions | undefined,
): string | undefined => {
	if (!failure.translationKey || !options?.translate) {
		return undefined;
	}

	return (
		options.translate(failure.translationKey, failure.extensions ?? {}) ||
		undefined
	);
};

export const getFailureMessage = (
	failure: ApiFailure,
	options?: GetFailureMessageOptions,
): string => {
	switch (failure.kind) {
		case 'validation':
			return (
				translateKey(failure, options) ??
				failure.detail ??
				failure.title ??
				failure.translationKey ??
				options?.fallback ??
				'Validation failed'
			);
		case 'problem':
			return (
				translateKey(failure, options) ??
				failure.detail ??
				failure.title ??
				failure.translationKey ??
				options?.fallback ??
				'An error occurred'
			);
		case 'network':
			return (
				failure.message ||
				options?.fallback ||
				'Network error - please check your connection'
			);
		case 'abort':
			return '';
		case 'unknown':
			return failure.message || options?.fallback || 'Something went wrong';
	}
};
