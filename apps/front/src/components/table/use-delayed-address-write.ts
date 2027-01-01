import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';

import { createDebouncer } from './debouncer';

/**
 * A write to the list's address that waits for typing to rest (the search
 * box). It is dropped when another page starts to open, and when the list
 * unmounts: a late write would land on the list's address and cancel that
 * opening. A change of the address on the same page (a drawer, a filter)
 * keeps it. `onDropped` runs once the navigation is over, so a list that is
 * still on screen puts the box back to what the address says.
 *
 * Typing again while the page opens starts a new write: the latest gesture
 * wins. `delayMs` is read once.
 */
export const useDelayedAddressWrite = (
	delayMs: number,
	onDropped: () => void,
) => {
	// No router in a bare hook test: nothing to listen to.
	const router = useRouter({ warn: false });
	const [debouncer] = useState(() => createDebouncer(delayMs));
	const latestOnDropped = useRef(onDropped);
	useEffect(() => {
		latestOnDropped.current = onDropped;
	}, [onDropped]);

	useEffect(() => {
		let dropped = false;
		const offBeforeNavigate = router?.subscribe('onBeforeNavigate', (event) => {
			if (event.pathChanged && debouncer.isPending()) {
				debouncer.cancel();
				dropped = true;
			}
		});
		const offResolved = router?.subscribe('onResolved', () => {
			// A text typed since then is still to be written: keep it in the box.
			if (dropped && !debouncer.isPending()) {
				dropped = false;
				latestOnDropped.current();
			}
		});
		return () => {
			offBeforeNavigate?.();
			offResolved?.();
			debouncer.cancel();
		};
	}, [router, debouncer]);

	return { schedule: debouncer.schedule, cancel: debouncer.cancel };
};
