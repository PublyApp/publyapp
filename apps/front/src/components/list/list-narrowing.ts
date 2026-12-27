/**
 * What narrows a list beyond its permanent scope: the committed search and the
 * filters the user (or the address) picked. A permanent scope (this
 * organisation) is not part of it. One place decides which of the three states
 * a list without rows is in: nothing yet, no result, or an error.
 */
export type Narrowing = {
	/** The committed search text; empty when none. */
	search: string;
	/** The active filters and the way to remove them. */
	filters?: { count: number; onClear: () => void };
};

/** For a list that has neither a search nor a filter. */
export const NO_NARROWING: Narrowing = { search: '' };

export type NarrowingCause = 'search' | 'filters' | 'both';

export const narrowingCause = ({
	search,
	filters,
}: Narrowing): NarrowingCause | null => {
	const hasSearch = search.length > 0;
	const hasFilters = (filters?.count ?? 0) > 0;
	if (hasSearch && hasFilters) {
		return 'both';
	}
	if (hasSearch) {
		return 'search';
	}
	return hasFilters ? 'filters' : null;
};
