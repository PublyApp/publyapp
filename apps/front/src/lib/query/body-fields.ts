import { createUntypedString } from '@microsoft/kiota-abstractions';

/** Sets `body[key]` to the wrapped string only when it is non-empty (create bodies). */
export const setString = <B, K extends keyof B>(
	body: B,
	key: K,
	value: string | undefined,
): void => {
	if (value) {
		body[key] = createUntypedString(value) as B[K];
	}
};

/**
 * Patch bodies: `undefined` leaves the field out, `null` clears it, a string
 * is wrapped. The value is already trimmed and URL-mapped by the caller.
 */
export const setNullableString = <B, K extends keyof B>(
	body: B,
	key: K,
	value: string | null | undefined,
): void => {
	if (value !== undefined) {
		body[key] = (value === null ? null : createUntypedString(value)) as B[K];
	}
};
