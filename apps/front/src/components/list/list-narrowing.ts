/**
 * What narrows a list beyond its permanent scope (this organisation): the
 * committed search and every filter, the address's included. All fields are
 * required: a list must count every filter its address can hold.
 */
export type Narrowing = {
	/** The committed search text; empty when none. */
	search: string;
	/** How many filters are active, whatever holds them (the address included). */
	filterCount: number;
	/** Removes the search and every filter, in one write to the address. */
	onClear: () => void;
};

export const NO_NARROWING: Narrowing = {
	search: '',
	filterCount: 0,
	onClear: () => undefined,
};

export const searchNarrowing = (search: {
	committed: string | undefined;
	clear: () => void;
}): Narrowing => ({
	search: search.committed ?? '',
	filterCount: 0,
	onClear: search.clear,
});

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
