import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';

/**
 * History bookkeeping for a drawer whose open flag lives in the URL.
 *
 * Open it with a PUSH, so the phone's Back button closes it and lands on the
 * list exactly as it was. Close it from inside the app with the function this
 * returns: it pops the entry the open pushed (no extra history step) and
 * returns true, or returns false when the drawer came from a link and has no
 * entry of its own — the caller then closes with a replace.
 */
export const useDrawerHistory = (isOpen: boolean): (() => boolean) => {
	const router = useRouter();
	const ownsEntryRef = useRef(false);
	const wasOpenRef = useRef(isOpen);

	// Every closed -> open change after mount is an open the app made.
	useEffect(() => {
		if (isOpen && !wasOpenRef.current) {
			ownsEntryRef.current = true;
		}
		wasOpenRef.current = isOpen;
	}, [isOpen]);

	return () => {
		if (!ownsEntryRef.current) {
			return false;
		}

		ownsEntryRef.current = false;
		router.history.back();
		return true;
	};
};
