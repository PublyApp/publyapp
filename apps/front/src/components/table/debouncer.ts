export type Debouncer = {
	schedule: (run: () => void) => void;
	cancel: () => void;
	/** A run is waiting for its timer. */
	isPending: () => boolean;
};

/**
 * Minimal trailing-edge debouncer. Each `schedule` call cancels any pending
 * run and starts a new timer; `cancel` drops a pending run without firing it.
 */
export const createDebouncer = (delayMs: number): Debouncer => {
	let timer: ReturnType<typeof setTimeout> | undefined;

	const cancel = (): void => {
		if (timer !== undefined) {
			clearTimeout(timer);
			timer = undefined;
		}
	};

	const schedule = (run: () => void): void => {
		cancel();
		timer = setTimeout(() => {
			timer = undefined;
			run();
		}, delayMs);
	};

	const isPending = (): boolean => timer !== undefined;

	return { schedule, cancel, isPending };
};
