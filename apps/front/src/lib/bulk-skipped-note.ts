type Translate = (key: string, options?: Record<string, unknown>) => string;

/** The confirmation sentence, plus how many selected items the action leaves out. */
export const withSkippedNote = (
	description: string,
	skipped: number,
	t: Translate,
): string =>
	skipped > 0
		? `${description} ${t('bulk-selection-skipped', { count: skipped })}`
		: description;
