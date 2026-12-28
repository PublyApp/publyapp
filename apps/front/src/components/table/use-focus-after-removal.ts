import { useEffect, useRef, type RefObject } from 'react';

/** When the row that held focus leaves the table (a confirmed removal), focus
 * falls to the page body; send it to the table's search box, which stays. */
export const useFocusAfterRemoval = (
	shell: RefObject<HTMLElement | null>,
	rowIds: string,
) => {
	const lastFocused = useRef<Element | null>(null);
	const seenIds = useRef(rowIds);
	useEffect(() => {
		const root = shell.current;
		const onFocusIn = (event: FocusEvent) => {
			if (event.target instanceof Element) {
				lastFocused.current = event.target;
			}
		};
		root?.addEventListener('focusin', onFocusIn);
		return () => root?.removeEventListener('focusin', onFocusIn);
	}, [shell]);
	useEffect(() => {
		if (seenIds.current === rowIds) {
			return;
		}
		seenIds.current = rowIds;
		const gone = lastFocused.current;
		if (gone && !gone.isConnected && document.activeElement === document.body) {
			lastFocused.current = null;
			shell.current?.querySelector<HTMLInputElement>('input')?.focus();
		}
	}, [rowIds, shell]);
};
