import { tabBrowserStorage } from '~/lib/browser-storage/browser-storage-instance';
import { forgetVisitedPaths } from '~/lib/navigation/use-back-to-parent';
import { forgetTabTenantId } from '~/lib/session/selected-tenant-storage';

export type LeaveNavigate = (options: {
	to: '/login';
	replace: true;
	reloadDocument: true;
	ignoreBlocker: true;
}) => Promise<void>;

/** The same move, left to the page's own leave guards. */
export type AskNavigate = (options: {
	to: '/login';
	replace: true;
	reloadDocument: true;
}) => Promise<void>;

const LEFT_AT_KEY = 'publyapp:left-for-person-at';
/** How long the page stays untouchable while the next one loads. */
const HOLD_MS = 10_000;

let leaving = false;

/** True while this document is on its way out. */
export const leavingNow = (): boolean => leaving;

/** True just after this tab left. */
export const leftForNewPersonRecently = (): boolean =>
	Date.now() - Number(tabBrowserStorage.get(LEFT_AT_KEY)) < 60_000;

/**
 * The one way a tab leaves for another person: a full page load of `/login`
 * (its guard opens the right surface), which drops typed text, every cached
 * read and every late answer at once, with no leave question. This tab's own
 * organisation and visited pages are forgotten. The page stays inert, so a
 * stopped load leaves a page that cannot be used: a reload opens the right
 * one, and a later return to the front may leave again once the hold ends.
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
			leaving = false;
			resolve();
		}, HOLD_MS);
	});
};

/**
 * The same leave when the page cannot tell whether the person changed: the
 * page's own leave guards may ask first. This tab's organisation and visited
 * pages are forgotten only if the page really unloads.
 */
export const askToLeaveForNewPerson = (navigate: AskNavigate): void => {
	window.addEventListener(
		'pagehide',
		() => {
			forgetTabTenantId();
			forgetVisitedPaths();
		},
		{ once: true },
	);
	void navigate({ to: '/login', replace: true, reloadDocument: true });
};
