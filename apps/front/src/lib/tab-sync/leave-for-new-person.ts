import { tabBrowserStorage } from '~/lib/browser-storage/browser-storage-instance';
import { forgetVisitedPaths } from '~/lib/navigation/use-back-to-parent';
import { forgetTabTenantId } from '~/lib/session/selected-tenant-storage';

export type LeaveNavigate = (options: {
	to: '/login';
	replace: true;
	reloadDocument: true;
	ignoreBlocker: true;
}) => Promise<void>;

const LEFT_AT_KEY = 'publyapp:left-for-person-at';
/** How long the page stays untouchable while the next one loads. */
const HOLD_MS = 10_000;

let leaving = false;

/** True while this document is on its way out. */
export const leavingNow = (): boolean => leaving;

/** True just after this tab left: the sign-out path then asks only once. */
export const leftForNewPersonRecently = (): boolean =>
	Date.now() - Number(tabBrowserStorage.get(LEFT_AT_KEY)) < 60_000;

/**
 * The one way a tab leaves for another person: a full page load of `/login`
 * (its guard opens the right surface), which drops typed text, every cached
 * read and every late answer at once, with no leave question. This tab's own
 * organisation and visited pages are forgotten. The page is inert while the
 * load runs; if the load is stopped, the hold ends and the tab can leave again.
 */
export const leaveForNewPerson = (navigate: LeaveNavigate): Promise<void> => {
	forgetTabTenantId();
	forgetVisitedPaths();
	tabBrowserStorage.set(LEFT_AT_KEY, String(Date.now()));
	const root = document.documentElement;
	root.inert = true;
	leaving = true;
	void navigate({
		to: '/login',
		replace: true,
		reloadDocument: true,
		ignoreBlocker: true,
	});
	return new Promise((resolve) => {
		window.setTimeout(() => {
			root.inert = false;
			leaving = false;
			resolve();
		}, HOLD_MS);
	});
};
