import { useEffect, useRef, type RefObject } from 'react';

/** After a removal the focused row is gone and focus falls to the page body:
 * send it to the table's search box, which stays. Runs after every render. */
export const useFocusAfterRemoval = (shell: RefObject<HTMLElement | null>) => {
	const lastFocused = useRef<Element | null>(null);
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
		const gone = lastFocused.current;
		if (gone && !gone.isConnected && document.activeElement === document.body) {
			lastFocused.current = null;
			shell.current?.querySelector<HTMLInputElement>('input')?.focus();
		}
	});
};
