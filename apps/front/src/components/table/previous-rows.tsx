import { createContext, useContext, type ReactNode } from 'react';
import type { QueryDisplayQuery } from '~/components/query-display';
import { cn } from '~/lib/utils';

/** True while the rows on screen are those of the page, sort, search or filter
 * the user just left. Every list surface provides it; the rows, the select-all
 * box and the pager read it. */
const PreviousRowsContext = createContext(false);

export const PreviousRowsProvider = ({
	value,
	children,
}: {
	value: boolean;
	children: ReactNode;
}) => <PreviousRowsContext value={value}>{children}</PreviousRowsContext>;

export const usePreviousRows = (): boolean => useContext(PreviousRowsContext);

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

/** For the element holding the rows: `inert` while they are the previous ones,
 * so nothing can be opened, selected or acted on just before it moves. */
export const usePreviousRowsProps = (className?: string) => {
	const isPrevious = usePreviousRows();
	return {
		inert: isPrevious,
		className:
			cn(
				className,
				isPrevious &&
					'opacity-60 transition-opacity motion-reduce:transition-none',
			) || undefined,
	};
};

/** The rows of a list that is not a table (cards, history). Two elements: a
 * screen reader ignores what an `inert` element says, `aria-busy` included. */
export const PreviousRowsRegion = ({
	className,
	rowsClassName,
	testId,
	children,
}: {
	className?: string;
	rowsClassName: string;
	testId?: string;
	children: ReactNode;
}) => (
	<div className={className} aria-busy={usePreviousRows() || undefined}>
		<div {...usePreviousRowsProps(rowsClassName)} data-testid={testId}>
			{children}
		</div>
	</div>
);
