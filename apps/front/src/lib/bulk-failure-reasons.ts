type Translate = (key: string, options?: Record<string, unknown>) => string;
type Exists = (key: string, options?: Record<string, unknown>) => boolean;

const RESPONSE_NAMESPACE = { ns: 'response-message' };

/**
 * One line per distinct reason of a refused bulk action, in our own words. An item
 * without a key, or with a key this page does not know yet, adds no line: the
 * screen then shows its own sentence, never the server's text or a raw key.
 */
export const bulkFailureReasons = (
	items: readonly { errorKey?: string | null }[],
	t: Translate,
	exists: Exists,
): string[] => [
	...new Set(
		items.flatMap(({ errorKey }) =>
			errorKey && exists(errorKey, RESPONSE_NAMESPACE)
				? [t(errorKey, RESPONSE_NAMESPACE)]
				: [],
		),
	),
];
