import { useEffect, useRef, type RefObject } from 'react';

/** After a removal the focused row is gone and focus falls to the page body:
 * send it to the table's search box, which stays. */
export const useFocusAfterRemoval = (
	shell: RefObject<HTMLElement | null>,
	rows: readonly { id: string }[],
) => {
	const ids = rows.map((row) => row.id).join(' ');
	const lastFocused = useRef<Element | null>(null);
	const seenIds = useRef(ids);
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
		if (seenIds.current === ids) {
			return;
		}
		seenIds.current = ids;
		const gone = lastFocused.current;
		if (gone && !gone.isConnected && document.activeElement === document.body) {
			lastFocused.current = null;
			shell.current?.querySelector<HTMLInputElement>('input')?.focus();
		}
	}, [ids, shell]);
};
