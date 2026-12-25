import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';

/**
 * History bookkeeping for a drawer whose open flag lives in the URL.
 *
 * Open it with a PUSH (`open`, or the caller's own navigation), so the phone's
 * Back button closes it and lands on the list exactly as it was. Closing from
 * inside the app pops the entry that opening pushed, so no extra step is left;
 * a drawer that came from a link has no entry of its own and closes in place
 * (`closeInPlace`, a replace). Returns the setter to hand to the drawer.
 */
export const useDrawerHistory = (
	isOpen: boolean,
	{ open, closeInPlace }: { open?: () => void; closeInPlace: () => void },
): ((next: boolean) => void) => {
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

	return (next) => {
		if (next) {
			open?.();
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
