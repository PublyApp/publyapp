import { createBrowserHistory } from '@tanstack/react-router';
import { screen } from '@testing-library/react';

/** The real browser history in jsdom, with one page before the list so a Back
 * that leaves the list is visible (the `BEFORE` stub route must exist). Back is
 * `window.history.back()`: popstate is async and blockers run after the move,
 * exactly as in a browser. */
export const createBrowserHistoryAfterOnePage = (listUrl: string) => {
	window.history.pushState(
		{ __TSR_index: 0, key: 'before', __TSR_key: 'before' },
		'',
		'/before',
	);
	window.history.pushState(
		{ __TSR_index: 1, key: 'list', __TSR_key: 'list' },
		'',
		listUrl,
	);

	return createBrowserHistory();
};

/** Where the browser is: the URL, and whether the page before the list shows. */
export const whereAmI = () => ({
	url: window.location.pathname + window.location.search,
	isOnPageBefore: screen.queryByTestId('BEFORE') !== null,
});

export const pressBack = (): void => window.history.back();

export const pressForward = (): void => window.history.forward();

export const wait = (ms: number) =>
	new Promise<void>((resolve) => {
		setTimeout(resolve, ms);
	});
