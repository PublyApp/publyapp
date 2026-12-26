import type { BrowserStorage } from '~/lib/browser-storage/browser-storage';
import {
	browserStorage,
	tabBrowserStorage,
} from '~/lib/browser-storage/browser-storage-instance';

export const SELECTED_TENANT_STORAGE_KEY = 'publyapp:selected-tenant-id';

/** Rotated at every sign-out; a tab value carrying another mark is stale. */
export const SIGN_OUT_MARK_STORAGE_KEY =
	'publyapp:selected-tenant-signout-mark';

const readTrimmed = (storage: BrowserStorage): string | null => {
	const value = storage.get(SELECTED_TENANT_STORAGE_KEY)?.trim();
	return value ? value : null;
};

const currentMark = (): string | null =>
	browserStorage.get(SIGN_OUT_MARK_STORAGE_KEY);

/** The tab's own value, unless a sign-out happened since it was written (a
 * tab that was asleep or away at sign-out never heard of it). No mark on both
 * sides (first use, storage blocked) counts as equal. */
const readTabValue = (): string | null =>
	tabBrowserStorage.get(SIGN_OUT_MARK_STORAGE_KEY) === currentMark()
		? readTrimmed(tabBrowserStorage)
		: null;

/**
 * The tenant workspace of this tab, kept in two places. The tab's own value
 * (`sessionStorage`) wins, so a choice made in another tab never moves a page
 * that is open here. The shared value (`localStorage`) is the last choice made
 * in any tab: the default of a tab that has none yet, so a deep link or a new
 * tab comes back to the same workspace instead of the org picker (review #1131
 * round 2). A pure UI preference: the tenant-scoped session cookie, not this
 * value, authorizes the API requests.
 */
export const readSelectedTenantId = (): string | null =>
	readTabValue() ?? readTrimmed(browserStorage);

const writeTabValue = (tenantId: string): void => {
	tabBrowserStorage.set(SELECTED_TENANT_STORAGE_KEY, tenantId);
	const mark = currentMark();
	if (mark === null) {
		tabBrowserStorage.remove(SIGN_OUT_MARK_STORAGE_KEY);
	} else {
		tabBrowserStorage.set(SIGN_OUT_MARK_STORAGE_KEY, mark);
	}
};

/** A pick: this tab's workspace and the default of the next tabs. */
export const writeSelectedTenantId = (tenantId: string): void => {
	writeTabValue(tenantId);
	browserStorage.set(SELECTED_TENANT_STORAGE_KEY, tenantId);
};

/** Fixes this tab on a workspace without changing the default of other tabs. */
export const pinTabTenantId = (tenantId: string): void => {
	writeTabValue(tenantId);
};

/** Forgets only this tab's own workspace; the shared default is another choice. */
export const forgetTabTenantId = (): void => {
	tabBrowserStorage.remove(SELECTED_TENANT_STORAGE_KEY);
	tabBrowserStorage.remove(SIGN_OUT_MARK_STORAGE_KEY);
};

/** Forgets this tab's workspace and the shared default (other tabs keep theirs). */
export const forgetSelectedTenantId = (): void => {
	tabBrowserStorage.remove(SELECTED_TENANT_STORAGE_KEY);
	tabBrowserStorage.remove(SIGN_OUT_MARK_STORAGE_KEY);
	browserStorage.remove(SELECTED_TENANT_STORAGE_KEY);
};

/**
 * Sign-out: forgets the workspace here and writes a new mark, which makes the
 * value of every other tab stale, running or not (a tab that was asleep gets
 * no message). Nothing reads a broadcast, so a late message cannot erase the
 * next person's choice.
 */
export const clearSelectedTenantId = (): void => {
	forgetSelectedTenantId();
	browserStorage.set(SIGN_OUT_MARK_STORAGE_KEY, String(Date.now()));
};
