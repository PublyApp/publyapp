import { useEffect, useRef } from 'react';

/**
 * A new page of rows starts at the top of the list: when the page number shown
 * in the list's pager has changed and its rows have arrived, the page scrolls
 * back to this zero-height mark (placed before the toolbar) if it is above the
 * visible area. Nothing is armed by a click: opening the size menu, changing
 * the size or refreshing never moves the page. The toolbar itself cannot be
 * the target: it is pinned, so scrolling to it does nothing.
 *
 * This is a component, not a hook, on purpose: a compiled hook added to
 * `ListPage` after `useListPage` shares its memo slots with the column cells
 * (their number follows the row count) and breaks the page.
 */
export const ListTopMark = ({
	rowsKey,
	isPrevious,
}: {
	rowsKey: string | undefined;
	isPrevious: boolean;
}) => {
	const mark = useRef<HTMLSpanElement>(null);
	const seenPage = useRef<string | null>(null);
	const seenRows = useRef(rowsKey);

	useEffect(() => {
		const box = mark.current;
		// While the previous rows are still shown, the new page has not arrived.
		if (!box || isPrevious) {
			return;
		}
		const page =
			box.parentElement?.querySelector(
				':scope > [data-list-pager] .publy-pager-current',
			)?.textContent ?? null;
		const moved =
			seenRows.current !== rowsKey &&
			seenPage.current !== null &&
			seenPage.current !== page;
		seenPage.current = page;
		seenRows.current = rowsKey;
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
	}, [rowsKey, isPrevious]);

	// gap-6 would add a gap for this zero-height mark: -mt-6 takes it back.
	return <span ref={mark} aria-hidden="true" className="-mt-6 block h-0" />;
};
