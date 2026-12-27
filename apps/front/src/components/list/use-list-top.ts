import { useEffect, useRef } from 'react';

/**
 * A new page of rows starts at the top of the list: after a click in `pager`,
 * once other rows have arrived, the page scrolls back to `anchor` (a
 * zero-height mark before the toolbar) when that mark is above the visible
 * area. The toolbar itself cannot be the target: it is pinned, so scrolling to
 * it does nothing.
 */
export const useListTop = (
	rowsKey: string | undefined,
	isPrevious: boolean,
) => {
	const anchor = useRef<HTMLSpanElement>(null);
	const pager = useRef<HTMLDivElement>(null);
	const latestKey = useRef(rowsKey);
	// The first row when the pager was pressed; null while no page is asked.
	const askedAt = useRef<{ key: string | undefined } | null>(null);

	useEffect(() => {
		latestKey.current = rowsKey;
	});

	useEffect(() => {
		const box = pager.current;
		const ask = () => {
			askedAt.current = { key: latestKey.current };
		};
		box?.addEventListener('click', ask, true);
		return () => box?.removeEventListener('click', ask, true);
	}, []);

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

	return [anchor, pager] as const;
};
