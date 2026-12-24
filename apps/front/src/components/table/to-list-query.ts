import type { QueryDisplayQuery } from '~/components/query-display';

/** How a list shows its query. Previous rows stay; an EMPTY previous page is
 * still loading, never « no result » for a question not answered yet. */
export const toListQuery = <TQuery extends QueryDisplayQuery>(
	query: TQuery,
	rowCount: number,
) => {
	const isPlaceholder = query.isPlaceholderData === true;
	const isEmptyPlaceholder = isPlaceholder && rowCount === 0;
	return {
		query: { ...query, isPending: query.isPending || isEmptyPlaceholder },
		isPrevious: isPlaceholder && rowCount > 0,
	};
};
