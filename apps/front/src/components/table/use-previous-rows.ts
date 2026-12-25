import { createContext, useContext } from 'react';
import { cn } from '~/lib/utils';

/** True while the rows on screen are those of the page, sort, search or filter
 * the user just left. Every list surface provides it; the rows, the select-all
 * box and the pager read it. */
export const PreviousRowsContext = createContext(false);

export const usePreviousRows = (): boolean => useContext(PreviousRowsContext);

/** The `aria-busy` of a list's outer element, absent at rest. */
export const useRowsBusy = (): true | undefined =>
	usePreviousRows() || undefined;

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
