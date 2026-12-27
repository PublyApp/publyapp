type Translate = (key: string, options?: Record<string, unknown>) => string;

/**
 * One line per distinct reason of a refused bulk action, in our own words. A
 * reason with a response key is translated; one without shows the screen's
 * sentence, never the server's text.
 */
export const bulkFailureReasons = (
	items: readonly { errorKey?: string | null }[],
	t: Translate,
): string[] => [
	...new Set(
		items.map((item) =>
			item.errorKey
				? t(item.errorKey, { ns: 'response-message' })
				: t('bulk-reason-unknown'),
		),
	),
];
