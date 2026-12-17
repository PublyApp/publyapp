import { useState } from 'react';

/** Confirm tone rule (conventions guide): red only for a destructive action.
 * The one place that turns an action's own menu variant into a dialog tone. */
export const confirmToneForVariant = (
	variant: string | null | undefined,
): 'danger' | 'primary' => (variant === 'destructive' ? 'danger' : 'primary');

/** Keeps the last tone while the dialog closes: callers derive the tone from a
 * pending action that is already null by then, which flashed the default red. */
export const useStickyTone = (
	isOpen: boolean,
	tone: 'danger' | 'primary',
): 'danger' | 'primary' => {
	const [shownTone, setShownTone] = useState(tone);
	if (isOpen && shownTone !== tone) {
		setShownTone(tone);
	}
	return isOpen ? tone : shownTone;
};
