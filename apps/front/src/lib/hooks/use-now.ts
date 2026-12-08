import { useMemo, useSyncExternalStore } from 'react';

const startOfLocalDay = (date: Date): number =>
	new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

const msUntilNextLocalMidnight = (now: Date): number =>
	new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() -
	now.getTime();

/** Wakes subscribers at each local midnight: the day can only change then. */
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

// Snapshots are start-of-day timestamps (numbers): identical within a day, so
// the store is stable between renders and changes only at local midnight.
const readToday = (): number => startOfLocalDay(new Date());

/**
 * The current local day as a Date (midnight), following the clock: stable
 * within a day and advancing at local midnight even on a page left open. The
 * clock is an external store, never read during render. Server render and
 * hydration use the same day as the first client read.
 */
export const useNow = (): Date => {
	const today = useSyncExternalStore(
		subscribeToDayChange,
		readToday,
		readToday,
	);

	return useMemo(() => new Date(today), [today]);
};
