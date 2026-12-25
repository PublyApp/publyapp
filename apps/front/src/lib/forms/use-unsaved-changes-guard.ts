import { type ShouldBlockFn, useBlocker } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';

export type UnsavedChangesGuardOptions = {
	isOpen: boolean;
	isDirty: boolean;
	onOpenChange: (isOpen: boolean) => void;
	/** A navigation that leaves the drawer open keeps the text: never ask. */
	keepsOpen?: (transition: Parameters<ShouldBlockFn>[0]) => boolean;
};

/**
 * Keeps a dirty drawer from being closed by accident: every way out (Cancel,
 * the cross, Escape, the backdrop) goes through `requestClose`, and leaving the
 * page is blocked until the user confirms. `setOpen` is the programmatic way
 * out (after a successful save): it never asks.
 */
export const useUnsavedChangesGuard = ({
	isOpen,
	isDirty,
	onOpenChange,
	keepsOpen,
}: UnsavedChangesGuardOptions) => {
	const bypassRef = useRef(false);
	const [isDiscardOpen, setIsDiscardOpen] = useState(false);
	const blocker = useBlocker({
		shouldBlockFn: (transition) =>
			isOpen && isDirty && !bypassRef.current && !keepsOpen?.(transition),
		withResolver: true,
		// The browser's « Leave site? » prompt too, but only with something to lose.
		enableBeforeUnload: () => isOpen && isDirty && !bypassRef.current,
	});

	// Read live: a save that ends later closes through a stale `setOpen`.
	const blockerRef = useRef(blocker);

	useEffect(() => {
		blockerRef.current = blocker;
	});

	useEffect(() => {
		if (isOpen) {
			bypassRef.current = false;
		}
	}, [isOpen]);

	const setOpen = (next: boolean, leave?: () => void) => {
		bypassRef.current = !next;
		// A Back is waiting on its prompt: let it finish instead of closing the
		// drawer a second time (that would pop one entry too many).
		if (!next && blockerRef.current.status === 'blocked') {
			blockerRef.current.proceed?.();
			return;
		}
		if (leave) {
			leave();
			return;
		}
		onOpenChange(next);
	};

	return {
		setOpen,
		requestClose: () => {
			if (isDirty) {
				setIsDiscardOpen(true);
				return;
			}
			setOpen(false);
		},
		dialogs: {
			isDiscardOpen,
			onDiscardOpenChange: setIsDiscardOpen,
			onDiscard: () => {
				setIsDiscardOpen(false);
				setOpen(false);
			},
			isNavigationBlocked: blocker.status === 'blocked',
			onLeavePage: () => blocker.proceed?.(),
			onStayOnPage: () => blocker.reset?.(),
		},
	};
};
