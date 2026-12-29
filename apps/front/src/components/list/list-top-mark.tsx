import { useEffect, useRef } from 'react';

/**
 * A new page of rows starts at the top of the list: when the page index has
 * changed and its rows have arrived, the page scrolls back to this zero-height
 * mark (placed before the toolbar) if it is above the visible area. Nothing is
 * armed by a click: opening the size menu, changing the size or refreshing
 * never moves the page. The toolbar itself cannot be the target: it is pinned,
 * so scrolling to it does nothing.
 *
 * This is a component, not a hook, on purpose: a compiled hook added to
 * `ListPage` after `useListPage` shares its memo slots with the column cells
 * (their number follows the row count) and breaks the page.
 */
export const ListTopMark = ({
	pageIndex,
	isPrevious,
	pullUp = '-mt-6',
}: {
	pageIndex: number;
	isPrevious: boolean;
	/** Takes back the gap the flex parent puts before this zero-height mark. */
	pullUp?: string;
}) => {
	const mark = useRef<HTMLSpanElement>(null);
	const seenPage = useRef(pageIndex);

	useEffect(() => {
		const box = mark.current;
		// While the previous rows are still shown, the new page has not arrived.
		if (!box || isPrevious) {
			return;
		}
		const moved = seenPage.current !== pageIndex;
		seenPage.current = pageIndex;
		if (!moved) {
			return;
		}
		const top = Math.max(
			0,
			box.closest('main')?.getBoundingClientRect().top ?? 0,
		);
		if (box.getBoundingClientRect().top < top) {
			box.scrollIntoView({ block: 'start' });
		}
	}, [pageIndex, isPrevious]);

	return (
		<span ref={mark} aria-hidden="true" className={`${pullUp} block h-0`} />
	);
};
