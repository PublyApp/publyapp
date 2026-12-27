type Translate = (key: string, options?: Record<string, unknown>) => string;

/**
 * The confirmation sentence, plus how many selected items the action leaves
 * out and why. `reasonKey` is the plural key that names that reason.
 */
export const withSkippedNote = (
	description: string,
	skipped: number,
	reasonKey: string,
	t: Translate,
): string =>
	skipped > 0
		? `${description} ${t(reasonKey, { count: skipped })}`
		: description;
