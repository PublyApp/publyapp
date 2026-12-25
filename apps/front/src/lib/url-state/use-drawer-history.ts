import { useRouter } from '@tanstack/react-router';
import { useLayoutEffect, useRef, useState } from 'react';
import {
	type UnsavedChangesGuardOptions,
	useUnsavedChangesGuard,
} from '~/lib/forms/use-unsaved-changes-guard';

/**
 * Everything a drawer whose open flag lives in the URL needs to live with the
 * browser's Back button. `isOpen` is the URL flag (not a value that waits for
 * data); `onOpenChange(true)` opens with a PUSH, `onOpenChange(false)` clears
 * the flag with a replace.
 *
 * - Back closes the drawer and lands on the list as it was.
 * - Closing from the app pops the entry the opening pushed. A drawer that has
 *   no entry of its own (a link, an opening by replace) closes in place.
 * - Unsaved text asks first; a close while a Back waits on that prompt lets the
 *   Back finish (`useUnsavedChangesGuard`).
 * - `setOpen` and `isCurrent` belong to the opening they were rendered in: the
 *   late answer of a save cannot close, or change, a drawer opened since.
 */
export const useDrawerHistory = ({
	onOpenChange,
	...options
}: UnsavedChangesGuardOptions) => {
	const { isOpen } = options;
	const { history } = useRouter();
	// One object per opening (and per closing), compared by identity.
	const [opening, setOpening] = useState({ isOpen });
	if (opening.isOpen !== isOpen) {
		setOpening({ isOpen });
	}

	const currentRef = useRef<object | null>(null);
	// Where the list stands in the history; nowhere until it was seen closed.
	const listIndexRef = useRef(Number.POSITIVE_INFINITY);
	// Layout: a form inside the drawer reports to it from its own mount effect.
	useLayoutEffect(() => {
		currentRef.current = opening;
		if (!opening.isOpen) {
			listIndexRef.current = history.location.state.__TSR_index;
		}

		return () => {
			currentRef.current = null;
		};
	}, [opening, history]);

	const guard = useUnsavedChangesGuard({
		...options,
		onOpenChange: (next) => {
			if (!next && history.location.state.__TSR_index > listIndexRef.current) {
				// Only once: a second click must not go back a second time.
				listIndexRef.current = Number.POSITIVE_INFINITY;
				history.back();
				return;
			}
			onOpenChange(next);
		},
	});

	const isCurrent = () => opening.isOpen && currentRef.current === opening;

	return {
		...guard,
		isCurrent,
		/** `leave` replaces the plain close, e.g. to go to what was just created. */
		setOpen: (next: boolean, leave?: () => void) => {
			if (next || isCurrent()) {
				guard.setOpen(next, leave);
			}
		},
	};
};
