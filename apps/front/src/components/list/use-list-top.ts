import { useEffect, useRef, type RefObject } from 'react';

/**
 * A new page of rows starts at the top of the list: after a click in `pager`,
 * once other rows have arrived, the page scrolls back to `anchor` (a
 * zero-height mark before the toolbar) when that mark is above the visible
 * area. The toolbar itself cannot be the target: it is pinned, so scrolling to
 * it does nothing.
 */
export const useListTop = (
	anchor: RefObject<HTMLSpanElement | null>,
	pager: RefObject<HTMLDivElement | null>,
	rowsKey: string | undefined,
	isPrevious: boolean,
) => {
	// The first row when the pager was pressed; null while no page is asked.
	const askedAt = useRef<{ key: string | undefined } | null>(null);

	useEffect(() => {
		const box = pager.current;
		const ask = () => {
			askedAt.current = { key: rowsKey };
		};
		box?.addEventListener('click', ask, true);
		return () => box?.removeEventListener('click', ask, true);
	}, [pager, rowsKey]);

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
	}, [anchor, rowsKey, isPrevious]);
};
