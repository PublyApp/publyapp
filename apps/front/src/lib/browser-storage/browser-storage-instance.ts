import { LocalStorageBrowserStorageAdapter } from './adapters/local-storage-browser-storage-adapter';
import { NullBrowserStorageAdapter } from './adapters/null-browser-storage-adapter';
import { SessionStorageBrowserStorageAdapter } from './adapters/session-storage-browser-storage-adapter';
import { BrowserStorage } from './browser-storage';
import type { IBrowserStorage } from './browser-storage.types';

const isBrowser = typeof window !== 'undefined';

const adapter: IBrowserStorage = isBrowser
	? new LocalStorageBrowserStorageAdapter()
	: new NullBrowserStorageAdapter();

const tabAdapter: IBrowserStorage = isBrowser
	? new SessionStorageBrowserStorageAdapter()
	: new NullBrowserStorageAdapter();

/** Shared by every tab of the browser. */
export const browserStorage = new BrowserStorage(adapter);

/** Private to this tab (survives a reload, dies with the tab). */
export const tabBrowserStorage = new BrowserStorage(tabAdapter);
