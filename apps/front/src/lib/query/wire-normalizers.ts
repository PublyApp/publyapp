/** Trim a maybe-string from the wire, returning `null` when it is absent,
 * non-string or blank. */
export const toTrimmedOrNull = (value: unknown): string | null => {
	if (typeof value !== 'string') {
		return null;
	}

	const trimmed = value.trim();
	return trimmed || null;
};
