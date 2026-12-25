import type { RouterHistory } from '@tanstack/react-router';

const goBackUnlessBlocked = async (history: RouterHistory): Promise<void> => {
	const { location } = history;

	for (const blocker of history._getBlockers()) {
		const isBlocked = await blocker.blockerFn({
			currentLocation: location,
			nextLocation: location,
			action: 'BACK',
		});

		if (isBlocked) {
			return;
		}
	}

	history.back({ ignoreBlocker: true });
};

/**
 * Presses the browser's Back button on a memory history. A memory history
 * never consults the blockers on Back (a browser history does, on popstate),
 * so this runs the registered blockers first, as the browser would, and only
 * goes back when none of them blocks. The target location is not known to a
 * memory history, so blockers see the current location as `nextLocation`.
 */
export const pressBack = (history: RouterHistory): void => {
	void goBackUnlessBlocked(history);
};
