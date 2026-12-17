import type {
	ApiFailure,
	FieldErrorCode,
} from '@org/shared-ts/lib/api-failure/types';

/** Turns a server field error code into text in the viewer's language. */
export type TranslateFieldError = (error: FieldErrorCode) => string;

/**
 * Sets each listed field's first server error; true if any was set. A field the
 * API sent a code for shows its translation; a field without one (an older
 * server, a handler-built problem) keeps the server's own message.
 */
export const applyValidationFailure = <TField extends string>(
	failure: ApiFailure,
	fields: readonly TField[],
	setError: (field: TField, error: { message: string }) => void,
	translate: TranslateFieldError,
): boolean => {
	if (failure.kind !== 'validation') {
		return false;
	}
	let mappedToField = false;
	for (const field of fields) {
		const code = failure.fieldErrorCodes?.[field]?.[0];
		const message = code ? translate(code) : failure.fieldErrors[field]?.[0];
		if (message) {
			setError(field, { message });
			mappedToField = true;
		}
	}
	return mappedToField;
};
