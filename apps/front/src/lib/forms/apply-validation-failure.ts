import type { ApiFailure } from '@org/shared-ts/lib/api-failure/types';

/** Sets each listed field's first server message; true if any was set. */
export const applyValidationFailure = <TField extends string>(
	failure: ApiFailure,
	fields: readonly TField[],
	setError: (field: TField, error: { message: string }) => void,
): boolean => {
	if (failure.kind !== 'validation') {
		return false;
	}
	let mappedToField = false;
	for (const field of fields) {
		const message = failure.fieldErrors[field]?.[0];
		if (message) {
			setError(field, { message });
			mappedToField = true;
		}
	}
	return mappedToField;
};
