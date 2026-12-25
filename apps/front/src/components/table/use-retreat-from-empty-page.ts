import { useEffect } from 'react';
import type { QueryDisplayQuery } from '~/components/query-display';

type EmptyPageCursor = { pageIndex: number; onPreviousPage: () => void };

/**
 * A page past the last one (rows deleted elsewhere) loads empty while earlier
 * pages still hold rows. Once the query has answered with no rows, step back:
 * one page per answer, so it ends on page 1 and never loops. A page that has
 * rows, is still loading, shows previous rows, or failed is left alone.
 */
export const useRetreatFromEmptyPage = (
	cursor: EmptyPageCursor,
	query: Pick<
		QueryDisplayQuery,
		'data' | 'isError' | 'isFetching' | 'isPlaceholderData'
	>,
	rowCount: number,
): void => {
	const { pageIndex, onPreviousPage } = cursor;
	const isEmptyPastFirst =
		pageIndex > 0 &&
		rowCount === 0 &&
		query.data !== undefined &&
		!query.isError &&
		!query.isFetching &&
		query.isPlaceholderData !== true;

	useEffect(() => {
		if (isEmptyPastFirst) {
			onPreviousPage();
		}
	}, [isEmptyPastFirst, onPreviousPage]);
};
