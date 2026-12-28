/**
 * What narrows a list beyond its permanent scope: the committed search and the
 * filters the user (or the address) picked. A permanent scope (this
 * organisation) is not part of it. One place decides which of the three states
 * a list without rows is in: nothing yet, no result, or an error.
 *
 * Every field is required: the type asks a list the question. It cannot check
 * the answer, so a list must count every filter its address can hold.
 */
export type Narrowing = {
	/** The committed search text; empty when none. */
	search: string;
	/** How many filters are active, whatever holds them (the address included). */
	filterCount: number;
	/** Removes the search and every filter, in one write to the address. */
	onClear: () => void;
};

/** For a list that has neither a search nor a filter. */
export const NO_NARROWING: Narrowing = {
	search: '',
	filterCount: 0,
	onClear: () => undefined,
};

/** A list with a search and no filter. */
export const searchNarrowing = (search: {
	committed: string | undefined;
	clear: () => void;
}): Narrowing => ({
	search: search.committed ?? '',
	filterCount: 0,
	onClear: search.clear,
});

/** Filters that live in the address but not in a list's declared filters. */
export type AddressFilters = { count: number; onClear: () => void };

export const NO_ADDRESS_FILTERS: AddressFilters = {
	count: 0,
	onClear: () => undefined,
};

export type NarrowingCause = 'search' | 'filters' | 'both';

export const narrowingCause = ({
	search,
	filterCount,
}: Pick<Narrowing, 'search' | 'filterCount'>): NarrowingCause | null => {
	const hasSearch = search.length > 0;
	const hasFilters = filterCount > 0;
	if (hasSearch && hasFilters) {
		return 'both';
	}
	if (hasSearch) {
		return 'search';
	}
	return hasFilters ? 'filters' : null;
};
