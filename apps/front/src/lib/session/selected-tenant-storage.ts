import type { BrowserStorage } from '~/lib/browser-storage/browser-storage';
import {
	browserStorage,
	tabBrowserStorage,
} from '~/lib/browser-storage/browser-storage-instance';

export const SELECTED_TENANT_STORAGE_KEY = 'publyapp:selected-tenant-id';

const readTrimmed = (storage: BrowserStorage): string | null => {
	const value = storage.get(SELECTED_TENANT_STORAGE_KEY)?.trim();
	return value ? value : null;
};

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
	readTrimmed(tabBrowserStorage) ?? readTrimmed(browserStorage);

/** A pick: this tab's workspace and the default of the next tabs. */
export const writeSelectedTenantId = (tenantId: string): void => {
	tabBrowserStorage.set(SELECTED_TENANT_STORAGE_KEY, tenantId);
	browserStorage.set(SELECTED_TENANT_STORAGE_KEY, tenantId);
};

/** Fixes this tab on a workspace without changing the default of other tabs. */
export const pinTabTenantId = (tenantId: string): void => {
	tabBrowserStorage.set(SELECTED_TENANT_STORAGE_KEY, tenantId);
};

/** Sign-out: forgets the workspace of this tab and the shared default. */
export const clearSelectedTenantId = (): void => {
	tabBrowserStorage.remove(SELECTED_TENANT_STORAGE_KEY);
	browserStorage.remove(SELECTED_TENANT_STORAGE_KEY);
};
