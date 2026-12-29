/**
 * One Publish / Schedule / Save "attempt" of the create drawer (#2179).
 *
 * An attempt is a generation: it stays current until something supersedes it
 * (a new attempt, Cancel/close, unmount). Every step checks `isCurrent` after
 * each await and before the request goes out, and `run` stops WAITING for a
 * request as soon as the attempt is superseded or a bounded time has passed
 * (per wait, not for the attempt as a whole: each step has its own limit).
 * Stopping the wait cannot recall a request that already left, but nothing
 * further is sent and nothing is navigated on its behalf.
 */
export const ATTEMPT_TIMEOUT_MS = 45_000;

export class AttemptCancelledError extends Error {}
export class AttemptTimedOutError extends Error {}

export type Attempt = {
	isCurrent: () => boolean;
	/** Resolves with `work`, or rejects with `AttemptCancelledError` once the
	 * attempt is superseded, or `AttemptTimedOutError` after the time limit.
	 * `onLateFailure` / `onLateSuccess` hear of `work` ending after the attempt
	 * was ended by `invalidate` (close, unmount): nobody is waiting for it any
	 * more. */
	run: <T>(
		work: Promise<T>,
		onLateFailure?: (error: unknown) => void,
		onLateSuccess?: (value: T) => void,
	) => Promise<T>;
};

export const createAttemptRegistry = (timeoutMs = ATTEMPT_TIMEOUT_MS) => {
	let generation = 0;
	const cancelers = new Set<(isLeaving: boolean) => void>();

	const supersede = (isLeaving: boolean) => {
		generation += 1;
		for (const cancel of cancelers) {
			cancel(isLeaving);
		}
	};
	/** The attempt in flight is ended because the person left. */
	const invalidate = () => supersede(true);

	/** Starts an attempt; any earlier one is superseded. */
	const begin = (): Attempt => {
		supersede(false);
		const mine = generation;
		const isCurrent = () => generation === mine;
		const run = <T>(
			work: Promise<T>,
			onLateFailure?: (error: unknown) => void,
			onLateSuccess?: (value: T) => void,
		): Promise<T> =>
			new Promise<T>((resolve, reject) => {
				if (!isCurrent()) {
					reject(new AttemptCancelledError());
					return;
				}
				const cancel = (isLeaving: boolean) => {
					cleanup();
					if (isLeaving) {
						work.then(onLateSuccess, onLateFailure ?? (() => undefined));
					}
					reject(new AttemptCancelledError());
				};
				const timer = setTimeout(() => {
					cleanup();
					reject(new AttemptTimedOutError());
				}, timeoutMs);
				const cleanup = () => {
					clearTimeout(timer);
					cancelers.delete(cancel);
				};
				cancelers.add(cancel);
				work.then(
					(value) => {
						cleanup();
						resolve(value);
					},
					(error: unknown) => {
						cleanup();
						reject(error);
					},
				);
			});
		return { isCurrent, run };
	};

	return { begin, invalidate };
};
