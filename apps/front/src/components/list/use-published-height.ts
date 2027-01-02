import { useEffect, type RefObject } from 'react';

/**
 * Reports the element's height now and at every resize, so a page can pin
 * something under it (the table header under the toolbar). Shared by the
 * list page's toolbar and `DataTableToolbar`: one measure, not two copies.
 */
export const usePublishedHeight = (
	element: RefObject<HTMLElement | null>,
	onHeightChange?: (height: number) => void,
) => {
	useEffect(() => {
		const node = element.current;
		if (!node) {
			return;
		}

		const publish = () => onHeightChange?.(node.offsetHeight);
		publish();
		if (typeof ResizeObserver === 'undefined') {
			return;
		}

		const observer = new ResizeObserver(publish);
		observer.observe(node);
		return () => observer.disconnect();
	}, [element, onHeightChange]);
};
