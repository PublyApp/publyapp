import type { SortingState } from '@tanstack/react-table';
import { useState } from 'react';

import type { ListPageProps } from './list-page';
import { rowPasses, sortRows } from './list-page-derive';
import type { ListFiltersValue, ListTab } from './list-types';

type ListSource<T extends { id: string }> = Pick<
	ListPageProps<T>,
	'rows' | 'columns' | 'filters' | 'locale' | 'query'
>;

/** What the user asked of the rows. */
type ListView<T> = {
	tab: ListTab<T> | undefined;
	filtersValue: ListFiltersValue;
	sorting: SortingState;
};

const applyView = <T extends { id: string }>(
	{ rows, columns, filters, locale }: ListSource<T>,
	{ tab, filtersValue, sorting }: ListView<T>,
): T[] =>
	sortRows(
		rows.filter(
			(row) =>
				(tab ? tab.match(row) : true) && rowPasses(row, filters, filtersValue),
		),
		columns,
		sorting,
		locale,
	);

/**
 * The rows of the page after its in-memory tab, filters and sort, and their
 * totals. While the rows are the previous ones, both stay as they were last
 * shown: the new filter is a question these rows do not answer, and applying
 * it to them would empty or reshuffle the list for nothing.
 */
export const useDisplayedRows = <T extends { id: string }>(
	source: ListSource<T>,
	view: ListView<T> & Pick<ListPageProps<T>, 'totals'>,
) => {
	const isPrevious = source.query.isPlaceholderData === true;
	const displayed = applyView(source, view);
	const totalCells = view.totals(displayed);
	// Compared by content: callers pass fresh objects on every render.
	const key = JSON.stringify([
		view.tab?.key,
		view.filtersValue,
		view.sorting,
		[...totalCells],
	]);
	const current = { key, view, totalCells };
	const [shown, setShown] = useState(isPrevious ? null : current);
	if (!isPrevious) {
		// A failed or first load shows no row: nothing to remember.
		if (source.query.data !== undefined && shown?.key !== key) {
			setShown(current);
		}
		return { displayed, totalCells };
	}

	if (!shown) {
		return { displayed: source.rows, totalCells };
	}

	return {
		displayed: applyView(source, shown.view),
		totalCells: shown.totalCells,
	};
};
