import { useMemo, useSyncExternalStore } from 'react';

import { buildVisibleMonthWindow } from './_scheduled-publication-helpers';

const monthKeyOf = (now: Date) => `${now.getFullYear()}-${now.getMonth()}`;

const msUntilNextLocalMidnight = (now: Date) =>
	new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() -
	now.getTime();

/** Wakes subscribers at each local midnight: the month can only change then. */
const subscribeToDayChange = (onChange: () => void) => {
	let timeoutId: ReturnType<typeof setTimeout>;
	const arm = () => {
		timeoutId = setTimeout(() => {
			onChange();
			arm();
		}, msUntilNextLocalMidnight(new Date()));
	};
	arm();
	return () => clearTimeout(timeoutId);
};

const noMonth = () => '';

/** The month the calendar shows, following the clock: it rolls over at local
 * midnight on the month boundary even on a page left open (the clock is an
 * external store, never read during render). */
export const useVisibleMonthWindow = () => {
	const monthKey = useSyncExternalStore(
		subscribeToDayChange,
		() => monthKeyOf(new Date()),
		noMonth,
	);
	// `monthKey` is the only clock input; the window is rebuilt from it alone.
	return useMemo(() => {
		const [year, month] = monthKey.split('-').map(Number);
		return buildVisibleMonthWindow(new Date(year ?? 0, month ?? 0, 1));
	}, [monthKey]);
};
