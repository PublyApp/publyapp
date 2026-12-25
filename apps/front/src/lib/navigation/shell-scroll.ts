import type { AnyRouter } from '@tanstack/react-router';

/** Names the scroller of the signed-in shell in the router's saved positions. */
export const SHELL_SCROLL_ID = 'app-shell-main';

const SHELL_SCROLLER = `[data-scroll-restoration-id="${SHELL_SCROLL_ID}"]`;

/** The shell scrolls, not the window. A list or a table that scrolls inside the
 * shell is named too, or a new page would inherit the place of the last one. */
export const shellScrollOptions = {
	scrollRestoration: true,
	scrollToTopSelectors: [
		SHELL_SCROLLER,
		'[data-scroll-restoration-id="list-rows"]',
		`${SHELL_SCROLLER} [data-slot="table-container"]`,
	],
};

const USER_MOVES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/**
 * The router restores a position once, when the page renders. If the rows are
 * still loading the page is too short, so Back would stop above the place left.
 * This keeps trying while the page grows, until the place is reached, the user
 * moves, or another navigation starts.
 */
export const restoreShellScrollWhileLoading = (router: AnyRouter): void => {
	const leftAt = new Map<string, number>();
	let waiting = new AbortController();

	router.subscribe('onBeforeLoad', ({ fromLocation }) => {
		waiting.abort();
		const key = fromLocation?.state.__TSR_key;
		const shell = document.querySelector(SHELL_SCROLLER);
		if (key && shell) {
			leftAt.set(key, shell.scrollTop);
		}
	});

	router.subscribe('onRendered', ({ toLocation, pathChanged }) => {
		const shell = document.querySelector(SHELL_SCROLLER);
		const top = leftAt.get(toLocation.state.__TSR_key ?? '') ?? 0;
		// The browser may round a position by less than one pixel.
		const isReached = () => shell === null || shell.scrollTop > top - 1;
		if (!shell || !pathChanged || isReached()) {
			return;
		}

		waiting = new AbortController();
		const { signal } = waiting;
		const stop = () => waiting.abort();
		const observer = new MutationObserver(() => {
			shell.scrollTop = top;
			if (isReached()) {
				stop();
			}
		});
		signal.addEventListener('abort', () => observer.disconnect());
		for (const move of USER_MOVES) {
			window.addEventListener(move, stop, { signal, passive: true });
		}
		observer.observe(shell, { childList: true, subtree: true });
	});
};
