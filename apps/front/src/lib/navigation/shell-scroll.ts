import type { AnyRouter } from '@tanstack/react-router';

/** Names the scroller of the signed-in shell in the router's saved positions. */
export const SHELL_SCROLL_ID = 'app-shell-main';

const byScrollId = (id: string) => `[data-scroll-restoration-id="${id}"]`;

const SHELL_SCROLLER = byScrollId(SHELL_SCROLL_ID);

/** The boxes of a list that move on their own, also sideways. */
const LIST_SCROLL_IDS = ['list-tools', 'list-chips', 'list-head', 'list-rows'];

/** The totals row of the library's table has no scroll name to give it: it is found by its own mark. */
const listTotals = () => document.querySelector('[data-grid-foot]');

/** From md the shell's main area scrolls, not the window. The router remembers every box that
 * scrolls and gives its place to the box found at the same spot of the next
 * page, so a box inside the shell must be listed here to start at 0. A selector
 * only reaches the first match. */
export const shellScrollOptions = {
	scrollRestoration: true,
	scrollToTopSelectors: [
		SHELL_SCROLLER,
		...LIST_SCROLL_IDS.map(byScrollId),
		listTotals,
		`${SHELL_SCROLLER} [data-slot="table-container"]`,
	],
};

/** What scrolls the page: the main area where the frame makes it a scroller
 * (from md), else the window (the phone). */
const pageScroller = (shell: Element): Element | null =>
	getComputedStyle(shell).overflowY === 'visible'
		? document.scrollingElement
		: shell;

/** Rows that take longer, or a list that became shorter, end the wait. */
const LONGEST_WAIT_MS = 10_000;

const USER_MOVES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/**
 * The router restores a position once, when the page renders. If the rows are
 * still loading the page is too short, so Back would stop above the place left.
 * This keeps trying while the page grows, until the place is reached, the user
 * moves, another navigation starts, or ten seconds have passed.
 */
export const restoreShellScrollWhileLoading = (router: AnyRouter): void => {
	const leftAt = new Map<string, number>();
	let waiting: AbortController | null = null;
	const stop = () => {
		waiting?.abort();
		waiting = null;
	};

	router.subscribe('onBeforeLoad', ({ fromLocation }) => {
		const isStillWaiting = waiting !== null;
		stop();
		const key = fromLocation?.state.__TSR_key;
		const shell = document.querySelector(SHELL_SCROLLER);
		// Left before the rows came: the place to return to is still the old one.
		if (key && shell && !isStillWaiting) {
			leftAt.set(key, pageScroller(shell)?.scrollTop ?? 0);
		}
	});

	router.subscribe('onRendered', ({ toLocation, pathChanged }) => {
		const shell = document.querySelector(SHELL_SCROLLER);
		const scroller = shell && pageScroller(shell);
		const top = leftAt.get(toLocation.state.__TSR_key ?? '') ?? 0;
		if (!shell || !scroller || !pathChanged || top === 0) {
			return;
		}

		const tryToReach = () => {
			scroller.scrollTop = top;
			// The browser may round a position by less than one pixel.
			return scroller.scrollTop > top - 1;
		};
		if (tryToReach()) {
			return;
		}

		waiting = new AbortController();
		const { signal } = waiting;
		const observer = new MutationObserver(() => {
			if (tryToReach()) {
				stop();
			}
		});
		const limit = setTimeout(stop, LONGEST_WAIT_MS);
		signal.addEventListener('abort', () => {
			observer.disconnect();
			clearTimeout(limit);
		});
		for (const move of USER_MOVES) {
			window.addEventListener(move, stop, { signal, passive: true });
		}
		observer.observe(shell, { childList: true, subtree: true });
	});
};
