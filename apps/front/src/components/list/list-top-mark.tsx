import { useEffect, useRef } from 'react';

/**
 * A new page of rows starts at the top of the list: after a click in the
 * list's pager, once other rows have arrived, the page scrolls back to this
 * zero-height mark (placed before the toolbar) when it is above the visible
 * area. The toolbar itself cannot be the target: it is pinned, so scrolling to
 * it does nothing. The pager is the `[data-list-pager]` box next to the mark.
 */
export const ListTopMark = ({
	rowsKey,
	isPrevious,
}: {
	rowsKey: string | undefined;
	isPrevious: boolean;
}) => {
	const mark = useRef<HTMLSpanElement>(null);
	// The first row when the pager was pressed; null while no page is asked.
	const askedAt = useRef<{ key: string | undefined } | null>(null);

	useEffect(() => {
		const pager = mark.current?.parentElement?.querySelector(
			':scope > [data-list-pager]',
		);
		const ask = () => {
			askedAt.current = { key: rowsKey };
		};
		pager?.addEventListener('click', ask, true);
		return () => pager?.removeEventListener('click', ask, true);
	}, [rowsKey]);

	useEffect(() => {
		const box = mark.current;
		if (
			!askedAt.current ||
			askedAt.current.key === rowsKey ||
			isPrevious ||
			!box
		) {
			return;
		}
		askedAt.current = null;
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
