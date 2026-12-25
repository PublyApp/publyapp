import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';

/**
 * History bookkeeping for a drawer whose open flag lives in the URL.
 *
 * Open it with a PUSH (`open`, or the caller's own navigation), so the phone's
 * Back button closes it and lands on the list exactly as it was. Closing from
 * inside the app pops the entry that opening pushed, so no extra step is left;
 * a drawer that came from a link has no entry of its own and closes in place
 * (`closeInPlace`, a replace). Closing a drawer that is already closed (Back
 * got there first) does nothing. Pass the URL flag, not a value that waits for
 * data, as `isOpen`. Returns the setter to hand to the drawer.
 */
export const useDrawerHistory = (
	isOpen: boolean,
	{ open, closeInPlace }: { open?: () => void; closeInPlace: () => void },
): ((next: boolean) => void) => {
	const router = useRouter();
	// The entry is ours from the moment the app opens the drawer until it is
	// closed by any means; both refs are live, so a stale callback reads them.
	const ownsEntryRef = useRef(false);
	const wasOpenRef = useRef(isOpen);
	const isMountedRef = useRef(true);

	useEffect(() => {
		if (!isOpen) {
			ownsEntryRef.current = false;
		} else if (!wasOpenRef.current) {
			ownsEntryRef.current = true;
		}
		wasOpenRef.current = isOpen;
	}, [isOpen]);

	// A save that ends after the page is gone must not touch the history.
	useEffect(() => {
		isMountedRef.current = true;

		return () => {
			isMountedRef.current = false;
		};
	}, []);

	return (next) => {
		if (next) {
			open?.();
			return;
		}

		if (!isMountedRef.current || !wasOpenRef.current) {
			return;
		}

		if (ownsEntryRef.current) {
			ownsEntryRef.current = false;
			router.history.back();
			return;
		}

		closeInPlace();
	};
};
