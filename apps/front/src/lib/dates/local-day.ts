/** Start of the local calendar day containing `date`, as a timestamp. */
export const startOfLocalDay = (date: Date): number =>
	new Date(date.getFullYear(), date.getMonth(), date.getDate()).valueOf();

/** Milliseconds from `now` until the next local midnight. */
export const msUntilNextLocalMidnight = (now: Date): number =>
	new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() -
	now.getTime();
