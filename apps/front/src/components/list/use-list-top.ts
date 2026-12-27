import { useCallback, useEffect, useRef } from 'react';

/**
 * A new page of rows starts at the top of the list: after a pager click, once
 * other rows have arrived, the page scrolls back to `anchor` (a zero-height
 * mark before the toolbar) when that mark is above the visible area. The
 * toolbar itself cannot be the target: it is pinned, so scrolling to it does
 * nothing.
 */
export const useListTop = (
	rowsKey: string | undefined,
	isPrevious: boolean,
) => {
	const anchor = useRef<HTMLSpanElement>(null);
	// The first row when the pager was pressed; null while no page is asked.
	const askedAt = useRef<{ key: string | undefined } | null>(null);

	useEffect(() => {
		const mark = anchor.current;
		if (
			!askedAt.current ||
			askedAt.current.key === rowsKey ||
			isPrevious ||
			!mark
		) {
			return;
		}
		askedAt.current = null;
		const top = Math.max(
			0,
			mark.closest('main')?.getBoundingClientRect().top ?? 0,
		);
		if (mark.getBoundingClientRect().top < top) {
			mark.scrollIntoView({ block: 'start' });
		}
	}, [rowsKey, isPrevious]);

	const onPageAsked = useCallback(() => {
		askedAt.current = { key: rowsKey };
	}, [rowsKey]);

	return [anchor, onPageAsked] as const;
};
